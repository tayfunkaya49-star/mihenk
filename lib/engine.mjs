import crypto from 'node:crypto';

/**
 * Deterministically serializes a JSON-compatible value with sorted object keys.
 * Preserves array order so canonical SHA-256 hashing is byte-identical across runtimes.
 */
export function canonicalStringify(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return '[' + value.map((item) => canonicalStringify(item)).join(',') + ']';
  }
  const keys = Object.keys(value).sort();
  const entries = keys
    .filter((k) => value[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalStringify(value[k])}`);
  return '{' + entries.join(',') + '}';
}

/**
 * Generates a URL-safe unique slug from a title.
 */
export function slugify(input) {
  const map = {
    ç: 'c', ğ: 'g', ı: 'i', İ: 'i', ö: 'o', ş: 's', ü: 'u',
    Ç: 'c', Ğ: 'g', Ö: 'o', Ş: 's', Ü: 'u'
  };
  const normalized = String(input || 'teklif')
    .replace(/[çğıİöşüÇĞÖŞÜ]/g, (ch) => map[ch] || ch)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const suffix = crypto.randomBytes(2).toString('hex');
  return `${normalized || 'teklif'}-${suffix}`;
}

/**
 * Computes authoritative deal pricing, delivery timeline, and payment schedule.
 * Strictly enforces `deal.min_margin_floor` so combined discounts or speed/payment
 * reductions never erode seller profitability.
 */
export function calculateDealPricing(deal, selection = {}, unlockedOffer = null) {
  const deliverables = Array.isArray(deal.deliverables) ? deal.deliverables : [];
  const speedTiers = Array.isArray(deal.speed_tiers) && deal.speed_tiers.length
    ? deal.speed_tiers
    : [{ id: 'standard', label_tr: 'Standart Teslimat', label_en: 'Standard Delivery', multiplier: 1, daysFactor: 1 }];
  const paymentPlans = Array.isArray(deal.payment_plans) && deal.payment_plans.length
    ? deal.payment_plans
    : [{ id: 'split50', label_tr: '%50 Peşin / %50 Teslimde', label_en: '50% Upfront / 50% Delivery', adjustmentPercent: 0, splits: [50, 50] }];

  const requestedSet = new Set(Array.isArray(selection.selectedIds) ? selection.selectedIds : []);
  const selectedDeliverables = deliverables.filter((d) => d.required || requestedSet.has(d.id));

  const baseSubtotal = selectedDeliverables.reduce((sum, item) => sum + Number(item.price || 0), 0);
  const baseDays = selectedDeliverables.reduce((sum, item) => sum + Number(item.days || 0), 0);

  const speedTier = speedTiers.find((t) => t.id === selection.speedTierId)
    || speedTiers.find((t) => t.id === 'standard')
    || speedTiers[0];

  const paymentPlan = paymentPlans.find((p) => p.id === selection.paymentPlanId)
    || paymentPlans.find((p) => p.id === 'split50')
    || paymentPlans[0];

  const speedMultiplier = Number(speedTier.multiplier ?? 1);
  const daysFactor = Number(speedTier.daysFactor ?? 1);
  const speedAdjustedTotal = Math.round(baseSubtotal * speedMultiplier);
  const speedAdjustment = speedAdjustedTotal - baseSubtotal;
  const estimatedDays = Math.max(1, Math.round(baseDays * daysFactor));

  const adjPercent = Number(paymentPlan.adjustmentPercent ?? 0);
  const rawPlanAdjustment = Math.round(speedAdjustedTotal * (adjPercent / 100));

  let planAdjustment = rawPlanAdjustment;
  let waivedFeeAmount = 0;
  let offerDiscount = 0;
  let appliedOffer = null;

  const offerActive = unlockedOffer && (
    !unlockedOffer.expiresAt || Number.isFinite(Date.parse(unlockedOffer.expiresAt)) && Date.parse(unlockedOffer.expiresAt) > Date.now()
  );

  if (offerActive) {
    appliedOffer = {
      id: unlockedOffer.id,
      type: unlockedOffer.type,
      title_tr: unlockedOffer.title_tr,
      title_en: unlockedOffer.title_en,
      bonusLabel_tr: unlockedOffer.bonusLabel_tr || null,
      bonusLabel_en: unlockedOffer.bonusLabel_en || null
    };

    if (unlockedOffer.waivePaymentFee && planAdjustment > 0) {
      waivedFeeAmount = planAdjustment;
      planAdjustment = 0;
    }

    const subtotalAfterPlan = speedAdjustedTotal + planAdjustment;
    const pct = Number(unlockedOffer.discountPercent || 0);
    const fixed = Number(unlockedOffer.fixedCredit || 0);
    if (pct > 0) {
      offerDiscount += Math.round(subtotalAfterPlan * (pct / 100));
    }
    if (fixed > 0) {
      offerDiscount += Math.round(fixed);
    }
  }

  const preFloorTotal = Math.max(0, speedAdjustedTotal + planAdjustment - offerDiscount);
  const marginFloor = Math.max(0, Number(deal.min_margin_floor || 0));
  const floorProtected = preFloorTotal < marginFloor;
  const finalTotal = Math.max(preFloorTotal, marginFloor);

  // If floor clamped the discount, reflect effective discount for clean buyer math
  const preOfferTotal = speedAdjustedTotal + rawPlanAdjustment;
  const netSavings = Math.max(0, preOfferTotal - finalTotal);

  const splits = Array.isArray(paymentPlan.splits) && paymentPlan.splits.length
    ? paymentPlan.splits
    : [100];
  const paymentSchedule = buildPaymentSchedule(finalTotal, splits, paymentPlan);

  const deliveryDate = new Date(Date.now() + estimatedDays * 86400_000).toISOString().slice(0, 10);

  return {
    currency: deal.currency || 'TRY',
    selectedIds: selectedDeliverables.map((d) => d.id),
    selectedDeliverables,
    speedTier,
    paymentPlan,
    baseSubtotal,
    speedAdjustment,
    speedAdjustedTotal,
    planAdjustment,
    waivedFeeAmount,
    offerDiscount,
    netSavings,
    preFloorTotal,
    finalTotal,
    floorProtected,
    marginFloor,
    estimatedDays,
    estimatedDeliveryDate: deliveryDate,
    paymentSchedule,
    appliedOffer
  };
}

function buildPaymentSchedule(total, splits, paymentPlan) {
  const sumWeights = splits.reduce((a, b) => a + Number(b || 0), 0) || 100;
  let remaining = total;
  return splits.map((weight, idx) => {
    const isLast = idx === splits.length - 1;
    const pct = Math.round((Number(weight) / sumWeights) * 100);
    const amount = isLast ? remaining : Math.round((total * Number(weight)) / sumWeights);
    remaining -= amount;
    return {
      step: idx + 1,
      percent: pct,
      amount,
      timing_tr: idx === 0
        ? 'Başlangıç / Mühürleme Anı'
        : isLast
          ? 'Final Teslimat ve Onay'
          : `${idx + 1}. Ara Faz Teslimi`,
      timing_en: idx === 0
        ? 'Kickoff / Upon Seal'
        : isLast
          ? 'Final Delivery & Sign-off'
          : `Milestone ${idx + 1} Delivery`,
      planId: paymentPlan.id
    };
  });
}

/**
 * Strips seller-only secrets before returning pricing to public buyer endpoints.
 */
export function sanitizePricingForBuyer(pricing) {
  const { marginFloor, floorProtected, preFloorTotal, ...safe } = pricing;
  return safe;
}

/**
 * Strips seller-only secrets before returning a deal to public buyer endpoints.
 */
export function sanitizeDealForBuyer(deal) {
  return {
    id: deal.id,
    slug: deal.slug,
    title: deal.title,
    subtitle: deal.subtitle,
    seller_name: deal.seller_name,
    seller_company: deal.seller_company,
    seller_email: deal.seller_email,
    payment_instructions: deal.payment_instructions,
    client_name: deal.client_name,
    client_company: deal.client_company,
    currency: deal.currency,
    deliverables: deal.deliverables,
    speed_tiers: deal.speed_tiers,
    payment_plans: deal.payment_plans,
    unlocked_offer: deal.unlocked_offer || null,
    status: deal.status,
    created_at: deal.created_at,
    updated_at: deal.updated_at
  };
}

/**
 * Evaluates behavioral telemetry to determine Close Probability, Hesitation Score,
 * section dwell distribution, and buyer objection diagnoses.
 */
export function analyzeDealTelemetry(deal, events = []) {
  const sectionDwell = { scope: 0, timeline: 0, payment: 0, terms: 0, summary: 0 };
  let totalDwellMs = 0;
  let toggleFlips = 0;
  let exitIntents = 0;
  let speedChanges = 0;
  let planChanges = 0;
  let views = 0;
  let lastEventAt = null;

  for (const ev of events) {
    if (!lastEventAt || ev.created_at > lastEventAt) {
      lastEventAt = ev.created_at;
    }
    const dwell = Math.max(0, Number(ev.dwell_ms || 0));
    if (dwell > 0) {
      totalDwellMs += dwell;
      const sec = sectionDwell[ev.section] !== undefined ? ev.section : 'summary';
      sectionDwell[sec] += dwell;
    }
    switch (ev.event_type) {
      case 'view':
        views += 1;
        break;
      case 'toggle':
        toggleFlips += 1;
        break;
      case 'speed_change':
        speedChanges += 1;
        break;
      case 'plan_change':
        planChanges += 1;
        break;
      case 'exit_intent':
        exitIntents += 1;
        break;
      default:
        break;
    }
  }

  const totalDwellSec = Math.round(totalDwellMs / 1000);
  const toggleScore = Math.min(40, toggleFlips * 10);
  const exitScore = Math.min(35, exitIntents * 25);
  const dwellFriction = totalDwellSec > 30 ? Math.min(25, Math.round((totalDwellSec - 30) * 0.4)) : 0;
  const hesitationScore = deal.status === 'sealed'
    ? 0
    : Math.min(100, toggleScore + exitScore + dwellFriction);

  let closeProbability = 35;
  if (deal.status === 'sealed') {
    closeProbability = 100;
  } else {
    closeProbability += Math.min(18, views * 6);
    closeProbability += Math.min(20, Math.round(totalDwellSec * 0.25));
    closeProbability += Math.min(14, (speedChanges + planChanges) * 5);
    closeProbability += deal.unlocked_offer ? 12 : 0;
    closeProbability -= Math.round(hesitationScore * 0.32);
    closeProbability = Math.max(8, Math.min(96, closeProbability));
  }

  const temperature = deal.status === 'sealed'
    ? 'sealed'
    : closeProbability >= 72
      ? 'hot'
      : closeProbability >= 45
        ? 'warm'
        : 'cold';

  const objections = [];
  if (deal.status !== 'sealed') {
    if (exitIntents > 0) {
      objections.push({
        code: 'exit_risk',
        severity: 'high',
        title_tr: 'Ayrılma / Bütçe Tereddüdü',
        title_en: 'Exit Intent / Budget Hesitation',
        detail_tr: `Alıcı sayfadan çıkmaya ${exitIntents} kez davrandı. Fiyat-değer dengesinde tetikleyici bir güvence gerekiyor.`,
        detail_en: `Buyer triggered exit intent ${exitIntents} time(s). Needs a trust-preserving concession or milestone clarity.`
      });
    }
    if (sectionDwell.payment >= 12000 || planChanges >= 2) {
      objections.push({
        code: 'payment_friction',
        severity: 'medium',
        title_tr: 'Ödeme Planı Hassasiyeti',
        title_en: 'Payment Terms Sensitivity',
        detail_tr: `Ödeme bölümünde ${Math.round(sectionDwell.payment / 1000)} sn geçirildi ve ${planChanges} kez plan değiştirildi.`,
        detail_en: `Spent ${Math.round(sectionDwell.payment / 1000)}s on payment terms with ${planChanges} plan switches.`
      });
    }
    if (toggleFlips >= 3 || sectionDwell.scope >= 15000) {
      objections.push({
        code: 'scope_uncertainty',
        severity: 'medium',
        title_tr: 'Kapsam Kararsızlığı',
        title_en: 'Scope Uncertainty',
        detail_tr: `Teslimat modülleri ${toggleFlips} kez açılıp kapatıldı. Hangi kalemin ROI getireceği netleştirilmeli.`,
        detail_en: `Deliverable modules toggled ${toggleFlips} times. Buyer is weighing ROI per optional module.`
      });
    }
    if (sectionDwell.timeline >= 10000 || speedChanges >= 2) {
      objections.push({
        code: 'timeline_friction',
        severity: 'low',
        title_tr: 'Teslimat Takvimi Odağı',
        title_en: 'Delivery Timeline Focus',
        detail_tr: `Teslimat hızı ${speedChanges} kez test edildi; takvim hassasiyeti yüksek.`,
        detail_en: `Delivery speed adjusted ${speedChanges} times; launch deadline matters.`
      });
    }
  }

  let recommendedAction = {
    tr: 'Alıcı odayı henüz inceliyor. İlk etkileşim sinyalleri geldikçe radar öneri üretecek.',
    en: 'Buyer is exploring the room. Actionable guidance will sharpen as behavioral signals arrive.'
  };

  if (deal.status === 'sealed') {
    recommendedAction = {
      tr: 'Anlaşma kriptografik olarak mühürlendi. Mühürlü PDF özetini indirip başlangıç ödemesini teyit edin.',
      en: 'Deal is cryptographically sealed. Download the signed summary and confirm kickoff payment.'
    };
  } else if (deal.unlocked_offer) {
    recommendedAction = {
      tr: 'Otonom Koruyucu Teklif devreye girdi. 24 saatlik pencere dolmadan kısa bir teyit mesajı atın.',
      en: 'Autonomous Guardrail Offer is active. Send a crisp follow-up before the 24h window expires.'
    };
  } else if (objections.some((o) => o.code === 'exit_risk')) {
    recommendedAction = {
      tr: 'Yüksek ayrılma riski: Ödeme esnekliği veya hızlı aksiyon bonusu öneren otonom kalkanı aktif tutun.',
      en: 'High exit risk: Keep autonomous payment flexibility or fast-action bonus armed.'
    };
  } else if (objections.some((o) => o.code === 'payment_friction')) {
    recommendedAction = {
      tr: 'Ödeme vadesi sorgulanıyor. 3 taksit farkını kaldıran veya %50/%50 seçeneğini vurgulayan not paylaşın.',
      en: 'Payment schedule friction detected. Highlight 50/50 split or waive installment markup.'
    };
  } else if (objections.some((o) => o.code === 'scope_uncertainty')) {
    recommendedAction = {
      tr: 'Alıcı kapsam modülleri arasında gidip geliyor. İsteğe bağlı 1 modülün ROI katkısını özetleyin.',
      en: 'Buyer is weighing optional modules. Clarify the ROI of the most toggled add-on.'
    };
  }

  return {
    views,
    totalDwellMs,
    totalDwellSec,
    sectionDwell,
    toggleFlips,
    speedChanges,
    planChanges,
    exitIntents,
    hesitationScore,
    closeProbability,
    temperature,
    objections,
    recommendedAction,
    lastEventAt
  };
}

/**
 * Evaluates secret seller guardrails against behavioral telemetry.
 * Never reveals margin floor; produces a bounded, time-limited offer when triggered.
 */
export function evaluateGuardrail(deal, events = [], existingOffer = null) {
  if (deal.status === 'sealed' || existingOffer) {
    return null;
  }
  const g = deal.guardrails;
  if (!g || !g.enabled) {
    return null;
  }

  const telemetry = analyzeDealTelemetry(deal, events);
  let triggerReason = null;

  if (g.onExitIntent && telemetry.exitIntents > 0) {
    triggerReason = 'exit_intent';
  } else if (g.minToggleFlips && telemetry.toggleFlips >= Number(g.minToggleFlips)) {
    triggerReason = 'toggle_flips';
  } else if (g.minHesitationSeconds && telemetry.totalDwellSec >= Number(g.minHesitationSeconds)) {
    triggerReason = 'hesitation_dwell';
  }

  if (!triggerReason) {
    return null;
  }

  const expiresAt = new Date(Date.now() + 24 * 3600_000).toISOString();
  const discountPercent = Math.min(20, Math.max(0, Number(g.discountPercent || 0)));
  const waivePaymentFee = Boolean(g.waivePaymentFee);

  const partsTr = [];
  const partsEn = [];
  if (discountPercent > 0) {
    partsTr.push(`%${discountPercent} Hızlı Onay İndirimi`);
    partsEn.push(`${discountPercent}% Fast-Action Credit`);
  }
  if (waivePaymentFee) {
    partsTr.push('Sıfır Vade Farkı ile Taksit Avantajı');
    partsEn.push('Zero-Fee Split Payment Upgrade');
  }
  if (g.bonusLabel_tr) {
    partsTr.push(g.bonusLabel_tr);
  }
  if (g.bonusLabel_en) {
    partsEn.push(g.bonusLabel_en);
  }

  return {
    id: `OFFER-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    type: g.type || 'fast_action_shield',
    title_tr: g.title_tr || '24 Saatlik Hızlı Karar Ayrıcalığı Açıldı',
    title_en: g.title_en || '24h Fast-Decision Privilege Unlocked',
    description_tr: partsTr.length ? partsTr.join(' + ') : 'Bugün mühürlenen anlaşmalar için özel kapsam koruma avantajı.',
    description_en: partsEn.length ? partsEn.join(' + ') : 'Special scope-lock privilege for agreements sealed within 24 hours.',
    discountPercent,
    waivePaymentFee,
    fixedCredit: Number(g.fixedCredit || 0),
    bonusLabel_tr: g.bonusLabel_tr || null,
    bonusLabel_en: g.bonusLabel_en || null,
    triggerReason,
    triggeredAt: new Date().toISOString(),
    expiresAt
  };
}

/**
 * Generates an immutable SHA-256 Cryptographic Scope-Lock Seal.
 */
export function createCryptographicSeal(deal, selection, pricing, buyerInfo) {
  const sealedAt = new Date().toISOString();
  const canonicalPayload = {
    version: 'MIHENK-SEAL-v1',
    dealId: deal.id,
    slug: deal.slug,
    title: deal.title,
    seller: {
      name: deal.seller_name,
      company: deal.seller_company,
      email: deal.seller_email
    },
    buyer: {
      name: String(buyerInfo.name || '').trim(),
      email: String(buyerInfo.email || '').trim(),
      company: String(buyerInfo.company || '').trim(),
      note: String(buyerInfo.note || '').trim()
    },
    deliverables: pricing.selectedDeliverables.map((d) => ({
      id: d.id,
      title: d.title,
      price: Number(d.price),
      days: Number(d.days),
      required: Boolean(d.required)
    })),
    speedTier: {
      id: pricing.speedTier.id,
      label_tr: pricing.speedTier.label_tr,
      label_en: pricing.speedTier.label_en,
      estimatedDays: pricing.estimatedDays,
      estimatedDeliveryDate: pricing.estimatedDeliveryDate
    },
    paymentPlan: {
      id: pricing.paymentPlan.id,
      label_tr: pricing.paymentPlan.label_tr,
      label_en: pricing.paymentPlan.label_en
    },
    currency: pricing.currency,
    finalTotal: pricing.finalTotal,
    paymentSchedule: pricing.paymentSchedule,
    appliedOffer: pricing.appliedOffer || null,
    selectionSnapshot: {
      selectedIds: pricing.selectedIds,
      speedTierId: pricing.speedTier.id,
      paymentPlanId: pricing.paymentPlan.id
    },
    sealedAt
  };

  const canonicalJson = canonicalStringify(canonicalPayload);
  const sha256Hash = crypto.createHash('sha256').update(canonicalJson, 'utf8').digest('hex');
  const sealId = `MHK-${sha256Hash.slice(0, 4).toUpperCase()}-${sha256Hash.slice(4, 8).toUpperCase()}`;

  return {
    sealId,
    sha256Hash,
    canonicalPayload,
    canonicalJson,
    sealedAt
  };
}

/**
 * Verifies a stored seal record by recomputing SHA-256 over its canonical payload.
 */
export function verifyCryptographicSeal(sealRecord) {
  if (!sealRecord) {
    return { valid: false, reason: 'not_found' };
  }
  const payload = typeof sealRecord.canonical_payload_json === 'string'
    ? JSON.parse(sealRecord.canonical_payload_json)
    : sealRecord.canonicalPayload;

  return verifyRawPayload(payload, sealRecord.sha256_hash || sealRecord.sha256Hash);
}

/**
 * Verifies arbitrary canonical JSON payload against an expected SHA-256 hex digest.
 */
export function verifyRawPayload(payloadOrJson, expectedHash) {
  let parsed;
  try {
    parsed = typeof payloadOrJson === 'string' ? JSON.parse(payloadOrJson) : payloadOrJson;
  } catch {
    return { valid: false, reason: 'invalid_json', computedHash: null };
  }

  const canonicalJson = canonicalStringify(parsed);
  const computedHash = crypto.createHash('sha256').update(canonicalJson, 'utf8').digest('hex');
  const cleanExpected = String(expectedHash || '').trim().toLowerCase();

  if (!/^[a-f0-9]{64}$/.test(cleanExpected)) {
    return { valid: false, reason: 'invalid_hash_format', computedHash, canonicalJson };
  }

  const a = Buffer.from(computedHash, 'hex');
  const b = Buffer.from(cleanExpected, 'hex');
  const valid = a.length === b.length && crypto.timingSafeEqual(a, b);

  return {
    valid,
    reason: valid ? 'verified' : 'hash_mismatch',
    computedHash,
    expectedHash: cleanExpected,
    canonicalJson
  };
}
