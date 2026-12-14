/* ─────────────────────────────────────────────
   g-value-meta-analysis.js
   All logic for the G-value meta-analysis page:
   data, Kendall tau-b, live chart, filter/toggle UI
   ───────────────────────────────────────────── */

/* ══════════════════════════════════════════════
   DATA
   Each entry:
     id       – unique integer
     label    – researcher(s) + year, shown on card
     pair     – "SourceMass–TestMass" material label
     pr       – SPD-predicted G-value
     ob       – measured (observed) G-value
     sd       – standard deviation of measurement
     year     – year of publication
     type     – category key (see below)
   ══════════════════════════════════════════════ */

/* ══════════════════════════════════════════════
   CATEGORIES (type field) — the 12 sections of the Excel file
   "Data for the G-value meta-analysis calculator.xlsx" (version of 08-12-26)
   and of the paper, in the same order:
     "high"            – mutually agreeing values from high precision Cavendish
                          experiments
     "speculative"     – speculative test mass (Pontikis Pb & Hg)
     "lowestval"       – lowest value selected (insufficient isolation)
     "conflictingHigh" – conflicting with other high precision values
     "conflictingPub"  – conflicting only with other values from the same publication
     "conflicting"     – values conflicting both externally and internally
                          ("double conflicting")
     "largescale"      – Poynting type experiments with large field masses
                          (several tons), intermediate range gravity
     "smallfield"      – Poynting type experiments with small field masses
     "homogenized"     – "Averages of missing values": averages of mixed/heterogeneous
                          compositions (Pontikis 1972,
                          and the two 19th-century multi-material trials Reich 1838 & Bailey 1843)
     "century19"       – 19th century Cavendish experiments
     "lowprec20"       – 20th century Cavendish experiments with low precision
                          but within the normal range
     "unique"          – experiments with unique designs
   Individual values behind a "conflicting" average (e.g. Luther 1997
   coated / uncoated) are not listed; only the average is.
   Notation for damping disks:
     SM – [TM ≪ DD]  means source mass – [test mass ≪ dominant damping disk]
     DD  = damping disk (aluminum)
     ECD = eddy current damper (steel/iron)
   ══════════════════════════════════════════════ */

/* Measurement data now lives in data/g-value-meta-analysis-data.json
   (see that file for the full list, grouped in the same order/
   categories as before, with the same id/label/pair/pr/ob/sd/year/
   type/scale/note fields). Loaded asynchronously below in BOOT. */

   let META_DATA = [];

const TYPE_LABELS = {
  high:            "Mutually agreeing values from high precision Cavendish experiments",
  speculative:     "Speculative test mass (Pontikis Pb & Hg)",
  lowestval:       "Lowest value selected (insufficient isolation)",
  conflictingHigh: "Conflicting with other high precision values",
  conflictingPub:  "Conflicting only with other values from the same publication",
  conflicting:     "Values conflicting both externally and internally",
  largescale:      "Poynting type experiments with large field masses (several tons) - intermediate range gravity",
  smallfield:      "Poynting type experiments with small field masses",
  homogenized:     "Averages of missing values",
  century19:       "19th century Cavendish experiments",
  lowprec20:       "20th century Cavendish experiments with low precision but within the normal range",
  unique:          "Experiments with unique designs",
};

/* ══════════════════════════════════════════════
   AGREEMENT WITHIN MARGINS OF ERROR
   ══════════════════════════════════════════════
   A prediction agrees with a measurement "within margins of error"
   when the measured value ± its standard deviation overlaps the
   predicted value ± the prediction's own standard deviation:

       |G_obs − G_pred|  ≤  SD_obs + σ_pred

   Both uncertainties count, not just the measurement's. Sky Darmos'
   equivalent ratio form: divide the measurement range by the
   prediction range; the prediction agrees when 1 lies between the
   smallest ratio (G_obs − SD_obs)/(G_pred + σ_pred) and the largest
   ratio (G_obs + SD_obs)/(G_pred − σ_pred). Example (Schlamminger
   2026-servo, Cu–Cu): the largest ratio is
   (6.673642 + 0.00015)/(6.673985 − 0.000228) = 1.0000052 ≥ 1, so SPD
   agrees, although the gap (0.000343) exceeds the measurement's own
   SD (0.00015).

   σ_pred is 0.000228 for every SPD prediction, whatever the
   composition; GR is the CODATA value 6.6743 ± 0.00015.            */

const SPD_SIGMA_PRED = 0.000228;
const GR_VALUE       = 6.6743;
const GR_SIGMA_PRED  = 0.00015;

function agreesWithinErrors(ob, sd, pred, sigmaPred) {
  return Math.abs(ob - pred) <= sd + sigmaPred + 1e-12;   // 1e-12: float-rounding guard on exact ties
}

const SCALE_LABELS = {
  lab:   "Laboratory",
  large: "Large-scale / long-range",
};

/* Categories and their order are exactly those of the Excel file
   "Data for the G-value meta-analysis calculator.xlsx" (08-12-26) and the paper.
   Titles use the Excel's own wording. */
const CATEGORIES = [
  { key: "high",            color: "#1a8c5c", title: TYPE_LABELS.high },
  { key: "speculative",     color: "#7a5c9e", title: TYPE_LABELS.speculative },
  { key: "lowestval",       color: "#7a7a40", title: TYPE_LABELS.lowestval },
  { key: "conflictingHigh", color: "#a8683c", title: TYPE_LABELS.conflictingHigh },
  { key: "conflictingPub",  color: "#b08a5a", title: TYPE_LABELS.conflictingPub },
  { key: "conflicting",     color: "#8a6040", title: TYPE_LABELS.conflicting },
  { key: "largescale",      color: "#c87a40", title: TYPE_LABELS.largescale },
  { key: "smallfield",      color: "#d49a62", title: TYPE_LABELS.smallfield },
  { key: "homogenized",     color: "#3f7a8c", title: TYPE_LABELS.homogenized },
  { key: "century19",       color: "#888",    title: TYPE_LABELS.century19 },
  { key: "lowprec20",       color: "#6f6f6f", title: TYPE_LABELS.lowprec20 },
  { key: "unique",          color: "#4c6f95", title: TYPE_LABELS.unique },
].map(c => ({ ...c, fn: m => m.type === c.key }));

/* ══════════════════════════════════════════════
   SPECULATIVE TEST MASS — MUTUALLY EXCLUSIVE COMPOSITIONS
   ══════════════════════════════════════════════
   Pontikis (1971) reported lead and mercury source masses paired with
   brass test masses ("reported"). Sky Darmos' re-evaluation is that he
   most likely also ran identical-material trials, lead–lead and
   mercury–mercury ("alleged"). Each source mass therefore has two
   candidate readings of the SAME experiment, and only one can be true,
   so they must never be selected together — doing so would count one
   source mass twice in the rank correlation and the Fisher
   combinations.

   The switch below picks exactly one group; entries in the other group
   are locked (greyed, not selectable) until the switch is flipped.
   Default is "alleged" (lead–lead, mercury–mercury).                    */

const SPECULATIVE_GROUPS = {
  alleged: {
    label: "Alleged",
    ids: [60, 61],   // Pb–Pb?, Hg–Hg?
    note: "Alleged composition: lead–lead and mercury–mercury, i.e. identical-material source and test masses.",
  },
  reported: {
    label: "Reported",
    ids: [62, 63],   // Pb–Brass, Hg–Brass
    note: "Reported composition: lead–brass and mercury–brass, exactly as published.",
  },
};
const SPECULATIVE_DEFAULT_MODE = "alleged";
let speculativeMode = SPECULATIVE_DEFAULT_MODE;

// True when m is a speculative entry belonging to the group that is
// currently switched off.
function isSpeculativeLocked(m) {
  if (m.type !== "speculative") return false;
  return !SPECULATIVE_GROUPS[speculativeMode].ids.includes(m.id);
}

function setSpeculativeMode(mode) {
  if (!SPECULATIVE_GROUPS[mode]) return;
  speculativeMode = mode;
  // Deselect the group that is now off; select everything in the group now on.
  Object.entries(SPECULATIVE_GROUPS).forEach(([key, group]) => {
    group.ids.forEach(id => (key === mode ? activeIds.add(id) : activeIds.delete(id)));
  });
  updateStats();
  renderCards();
}

const FILTERS = [
  { key: "bigsd",       label: "SD ≥ 0.01",                        fn: m => m.sd >= 0.01 },
  { key: "outofrange",  label: "Outside 6.666 – 6.676",            fn: m => m.ob < 6.666 || m.ob > 6.676 },
  { key: "largescale",  label: "Poynting, large field masses",      fn: m => m.type === "largescale" },
  { key: "smallfield",  label: "Poynting, small field masses",      fn: m => m.type === "smallfield" },
  { key: "lowprec",     label: "Low precision (19th & 20th century)", fn: m => m.type === "century19" || m.type === "lowprec20" },
  { key: "unique",      label: "Unique designs",                    fn: m => m.type === "unique" },
  { key: "homogenized", label: "Averages of missing values",        fn: m => m.type === "homogenized" },
  { key: "speculative", label: "Speculative test mass",             fn: m => m.type === "speculative" },
  { key: "lowestval",   label: "Lowest value selected",             fn: m => m.type === "lowestval" },
  { key: "conflicting", label: "Double conflicting values",         fn: m => m.type === "conflicting" },
];
/* ══════════════════════════════════════════════
   STATE
   ══════════════════════════════════════════════ */

// Default selection (the paper's): every category except the double
// conflicting values ("conflicting"), the Poynting experiments with large
// field masses ("largescale", intermediate range gravity) and the averages
// of missing values ("homogenized"). The SD ≥ 0.01 and "Outside 6.666 –
// 6.676" filters (below) are then applied on top.
const DEFAULT_EXCLUDED_TYPES = new Set(["conflicting","largescale","homogenized"]);
let activeIds;   // initialized once META_DATA loads — see BOOT at bottom
// Default filters: SD ≥ 0.01 and "Outside 6.666 – 6.676" (as in the paper's default selection).
let activeFilters = new Set(["bigsd", "outofrange"]);
let openDetails   = new Set();

function isFilteredOut(m) {
  return [...activeFilters].some(k => FILTERS.find(f => f.key === k).fn(m));
}

function getActiveData() {
  // Return the active filtered set directly — no averaging.
  // Entries that share the same predicted value are handled correctly
  // by tau-b via the T1 (prediction-tie) count; their relationships
  // with all other entries are still fully counted as concordant or
  // discordant pairs.
  // Locked speculative entries (the composition currently switched off)
  // are excluded here as a safety net, so the two mutually exclusive
  // readings of Pontikis (1971) can never both reach the statistics.
  const active = META_DATA.filter(
    m => activeIds.has(m.id) && !isFilteredOut(m) && !isSpeculativeLocked(m)
  );

  // Safety net: if the same underlying measurement is ever stored under
  // two different ids (as Hubler 1995-A once was, in both the
  // lowest-value and large-scale categories), this makes sure it is
  // never counted twice. Currently no such duplicates exist.
  const seen = new Set();
  const deduped = [];
  for (const m of active) {
    const key = `${m.label}|${m.pair}|${m.pr}|${m.ob}|${m.sd}|${m.year}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(m);
  }
  return deduped;
}

/* ══════════════════════════════════════════════
   KENDALL TAU-B+  (with tie correction)
   ══════════════════════════════════════════════

   NOTE: this is a deliberate, named departure from standard tau-b,
   not standard tau-b itself. Standard tau-b (the common convention,
   e.g. SciPy's kendalltau) drops pairs tied on BOTH predicted and
   observed value entirely: they contribute to neither C, D, T1, nor
   T2, on the reasoning that no ordering information is present when
   neither dimension varies between the pair.

   Sky Darmos' call for this dataset: a "joint tie" -- two different
   experiments, different masses/years, independently landing on the
   same predicted AND observed value -- is not uninformative here. It
   is itself a striking piece of concordant evidence (motivated by
   prior Eotvos-experiment analysis, where identical composition
   producing identical measured gravity was counted as support, not
   noise). So here, joint ties are counted as CONCORDANT -- they enter
   the numerator -- while T1 and T2 remain pure exclusive tie-counts
   (predicted-only, observed-only), unaffected by joint ties. Formula,
   with C = concordant pairs EXCLUDING joint ties (as in the page's
   method text):
     tau_b+ = (C - D + Txy) / sqrt((C+D+T1+Txy) * (C+D+T2+Txy))
   NOTATION: the variable C in the code below is C + Txy (a joint tie
   does C++), so the code computes (C - D) / sqrt((P-T2)*(P-T1)),
   which is exactly the formula above because C+D+T1+Txy = P-T2
   algebraically. The dashboard's "Concordant" count is this C + Txy.
   This keeps the denominator large enough that perfect agreement can
   never push tau_b+ above 1. In the default selection (SD ≥ 0.01
   filter on) no pair is affected. With the SD filter off, two joint
   ties appear: De Boer (1987) & Lamporesi (2008), and Goldblum
   (1987) & Ritter (1990).

   Method (from Sky Darmos):
   ─────────────────────────
   1. Count concordant pairs C, discordant pairs D, and tied pairs
      T_X (ties on predicted only) and T_Y (ties on observed only) by
      scanning all (i,j) pairs. Joint ties add to C only (see NOTE).

   2. tau_b+ = (C − D + T_XY) / sqrt((C+D+T_X+T_XY)(C+D+T_Y+T_XY))
      — computed here as sqrt((P−T2)(P−T1)) with T1=T_X, T2=T_Y,
      which is algebraically identical (see NOTE above).

   3. Significance (z, p) does NOT use tau_b+ directly. The exact
      asymptotic variance of tau_b+ under this tie structure has no
      clean closed form, and deriving one isn't obviously more
      trustworthy than the alternative below. Instead:
        - Only the T = T_X + T_Y exclusive ties are "still ambiguous"
          (joint ties are already resolved into C, not part of this).
        - Search net = -T, -T+2, ..., T for the SMALLEST net such
          that the tau-a candidate (S+net)/P first exceeds tau_b+.
          That is the "next higher tau-a".
        - sigma = sqrt(2(2n+5) / 9n(n−1))  [simple, uncorrected tau-a
          variance — exact only when there are no ties, used here as
          a proxy]
        - z = (next higher tau-a) / sigma
        - p = right-tailed normal CDF of z
      The nearest attainable value above tau_b+ is used, not the
      maximum (S+T)/P. The result therefore sits between the two:
      slightly more favourable than plugging tau_b+ into the simple
      formula directly, and less favourable than the maximum.
   ══════════════════════════════════════════════ */

function kendallTauB(data) {
  const n = data.length;
  if (n < 2) return { tau: null, z: null, p: null, n, C: 0, D: 0, T1: 0, T2: 0, Txy: 0, tauStd: null, zStd: null, pStd: null };

  let C = 0, D = 0, T1 = 0, T2 = 0, Txy = 0;

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const dP = data[i].pr - data[j].pr;
      const dO = data[i].ob - data[j].ob;

      const tieP = Math.abs(dP) < 1e-9;
      const tieO = Math.abs(dO) < 1e-9;

      if (tieP && tieO) {
        // Joint tie (tau-b+, not standard tau-b): counted as concordant
        // (C++ only). Deliberate departure from standard tau-b (which
        // drops joint ties entirely) — see header note above. Applies
        // to no pair in the default selection (SD ≥ 0.01 filter on); with
        // the SD filter off, to two: De Boer (1987) & Lamporesi (2008),
        // and Goldblum (1987) & Ritter (1990).
        //
        // NOTE: added to C only — NOT to T1 or T2. Per the exact
        // formula tau = (C-D+Txy) / sqrt((C+D+Tx+Txy)*(C+D+Ty+Txy)),
        // with C excluding joint ties, Txy appears in the numerator and
        // in both denominator factors — all of which this single C++
        // reproduces, because C+D+Tx+Txy = P-Ty. T1/T2 stay pure
        // exclusive tie-counts (predicted-only / observed-only).
        // Adding Txy to T1/T2 as well (an earlier bug here)
        // double-benefits joint ties and can push tau above what a
        // perfect-agreement case should give — with the correct
        // formula, all-joint-tie data gives tau = 1 exactly, never more.
        C++;
        Txy++;   // counted separately only for the standard tau-b comparison below
      } else if (tieP) {
        // Tied on predicted only
        T1++;
      } else if (tieO) {
        // Tied on observed only
        T2++;
      } else if (dP * dO > 0) {
        C++;
      } else {
        D++;
      }
    }
  }

  const P     = n * (n - 1) / 2;
  const S     = C - D;

  // tau_b+ denominator: sqrt((P-T2)*(P-T1)), with T1/T2 as pure
  // exclusive tie-counts (joint ties already folded into C above,
  // not into T1/T2 — see NOTE above). This is algebraically identical
  // to Sky Darmos' C+D+Tx+Txy / C+D+Ty+Txy form: e.g.
  // C+D+T1+Txy = P-T2 exactly when T1,T2 exclude Txy.
  const denom = Math.sqrt((P - T2) * (P - T1));
  const tau   = denom === 0 ? 0 : S / denom;

  // ── Significance: "next higher tau-a" method ──────────────────────
  // The exact asymptotic variance of tau_b+ under this tie structure
  // is not a clean closed form — deriving it properly is genuinely
  // messy, and not obviously more trustworthy than the alternative
  // below even if we did. Instead we get a p-value by deliberately
  // using the SIMPLE, well-known tau-a variance (which assumes no
  // ties) as a proxy, applied to a tau-a value chosen as the nearest
  // attainable value above tau_b+ (not the most flattering one):
  //
  //   Only the T1+T2 EXCLUSIVE ties (T_X, T_Y) are "still ambiguous"
  //   here — joint ties (T_XY) are already resolved into C above, not
  //   part of this search. Each exclusive tied pair could in
  //   principle have been concordant (+1 to S) or discordant (-1 to
  //   S); we search over net = -T, -T+2, ..., T for the SMALLEST net
  //   such that the resulting tau-a candidate (S+net)/P first exceeds
  //   the true tau_b+. That "next higher tau-a" is then used as the
  //   numerator for z, with the simple uncorrected tau-a sigma as the
  //   denominator. We pick the NEAREST attainable value above tau_b+,
  //   not the maximum (S+T)/P (every exclusive tie going the favourable
  //   way), which would be the most flattering choice. So the result
  //   sits between the two: slightly more favourable than using tau_b+
  //   directly in the simple formula, and less favourable than the
  //   maximum. (Paper's 19 rows: z = 4.12 direct, 4.16 here, 4.30 max.)
  const sigma = Math.sqrt((2 * (2 * n + 5)) / (9 * n * (n - 1)));

  let z, adjustedTau;
  const T = T1 + T2;   // exclusive tied pairs only (T_XY excluded — already in C)

  if (T === 0) {
    // No exclusive ties: tau-a and tau_b+ coincide already.
    adjustedTau = tau;
    z = sigma === 0 ? 0 : tau / sigma;
  } else {
    // Full set of attainable net shifts: -T, -T+2, ..., T (same parity
    // as T). Scanning upward, the first candidate above tau_b+ is the
    // smallest one. For S > 0 only positive shifts can qualify; for
    // S <= 0, zero or negative shifts can too, so they must be searched.
    let found = false;
    for (let net = -T; net <= T; net += 2) {
      const candidateTau = (S + net) / P;
      if (candidateTau > tau) {
        adjustedTau = candidateTau;
        found = true;
        break;
      }
    }
    if (!found) adjustedTau = tau;

    z = sigma === 0 ? 0 : adjustedTau / sigma;
  }

  // Right-tailed p-value, computed directly on the tail (see
  // normalUpperTail below) rather than as 1 − CDF, so very small
  // p-values keep full precision.
  const p = normalUpperTail(z);

  // ── Standard tau-b, shown beside tau_b+ for comparison ────────────
  // Standard tau-b drops joint ties entirely:
  //   tau_b = (C0 - D) / sqrt((C0 + D + T1)(C0 + D + T2)),  C0 = C - Txy
  // (C0+D+T1 = P-T2-Txy and C0+D+T2 = P-T1-Txy). The p-value uses the
  // SAME "next higher tau-a" procedure as above, so the two are directly
  // comparable; the only difference is that the joint-tied pairs are now
  // ambiguous as well (they could have gone either way), so the shift k
  // runs over -T', -T'+2, ..., T' with T' = T1 + T2 + Txy.
  const Sstd     = (C - Txy) - D;
  const denomStd = Math.sqrt((P - T2 - Txy) * (P - T1 - Txy));
  const tauStd   = denomStd === 0 ? 0 : Sstd / denomStd;
  const Tstd     = T1 + T2 + Txy;
  let adjustedTauStd = tauStd;
  if (Tstd > 0) {
    for (let net = -Tstd; net <= Tstd; net += 2) {
      const cand = (Sstd + net) / P;
      if (cand > tauStd) { adjustedTauStd = cand; break; }
    }
  }
  const zStd = sigma === 0 ? 0 : adjustedTauStd / sigma;
  const pStd = normalUpperTail(zStd);

  return { tau, z, p, n, C, D, T1, T2, Txy, S, adjustedTau, tauStd, adjustedTauStd, zStd, pStd };
}

/* ══════════════════════════════════════════════
   NORMAL UPPER TAIL  —  P(Z > z) for a standard normal Z
   ══════════════════════════════════════════════
   Accurate to about 1e-13 relative error (usually ~1e-15) for every z,
   with no dependencies. This replaces the Abramowitz & Stegun 26.2.17
   polynomial, which only guarantees an ABSOLUTE error of 7.5e-8 (so
   p-values near 1e-8 carried a ~0.2 % relative error) and, combined
   with computing the tail as 1 − CDF, rounded p to exactly 0 once
   z ≳ 8.5.

   Two exact expansions, each used where it is numerically safe:

   • 0 ≤ z < 2.5 — Taylor series of the CDF
       Φ(z) = 1/2 + φ(z) · Σ_{n≥0} z^(2n+1) / (1·3·5···(2n+1)),
       so P(Z > z) = 1/2 − φ(z) · Σ …     (φ = standard normal density)

   • z ≥ 2.5 — continued fraction for the Mills ratio, evaluated with
     the modified Lentz algorithm
       P(Z > z) = φ(z) / ( z + 1/( z + 2/( z + 3/( z + … ))) )
     This is computed directly on the tail, so there is no
     "1 − (1 − tiny)" cancellation.

   Negative z uses P(Z > −a) = 1 − P(Z > a). For z > 38.6 the true value
   is below the smallest representable double, so 0 is returned.       */

function normalUpperTail(z) {
  if (Number.isNaN(z)) return NaN;
  if (z < 0) return 1 - normalUpperTail(-z);
  if (z === 0) return 0.5;
  if (z > 38.6) return 0;
  const phi = Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI);

  if (z < 2.5) {
    let term = z, sum = z;
    for (let n = 1; n < 200; n++) {
      term *= z * z / (2 * n + 1);
      sum  += term;
      if (term < sum * 1e-17) break;
    }
    return 0.5 - phi * sum;
  }

  const TINY = 1e-300;
  let f = z, Cc = z, Dd = 0;
  for (let n = 1; n < 2000; n++) {
    Dd = z + n * Dd; if (Dd === 0) Dd = TINY; Dd = 1 / Dd;
    Cc = z + n / Cc; if (Cc === 0) Cc = TINY;
    const delta = Cc * Dd;
    f *= delta;
    if (Math.abs(delta - 1) < 1e-16) break;
  }
  return phi / f;
}

/* ══════════════════════════════════════════════
   RANGE-BASED p-VALUES (Fisher) AND COMPARATIVE LIKELIHOOD (product)
   ══════════════════════════════════════════════

   Each measurement can carry up to two independent, per-measurement
   quantities (see big_g_measured_values.md for the derivation):

   • `pAgr`  — "range-based" / agreement-in-value p-value. Null
     hypothesis: big-G could be any value ("no-pattern" null). Count
     how many values in the 6.666–6.676 null range agree with the
     SPD prediction at least as well as the observed value does,
     divide by the size of that range at matching decimal precision.
     Not every measurement has one — some fall outside the
     6.666–6.676 null range the method is defined over.

   • `pComp` — comparative LIKELIHOOD (not a p-value) of GR against
     SPD. The predecessor theory is Newtonian/GR gravity, i.e. the
     CODATA-recommended G = 6.6743 ± 0.00015. Computed from the
     chi-square each theory gets for the same observation,
     χ² = (G_obs − G_pred)² / (σ_obs² + σ_pred²), the likelihood-ratio
     improvement I = exp((χ²_GR − χ²_SPD)/2), and L = 1/(1+I): the
     probability that the observation came from GR rather than SPD when
     both are equally likely beforehand. Available for every
     measurement, inside the 6.666–6.676 range or not.

   The two are combined differently. The range-based p-values are real
   p-values, so they are combined with Fisher's method. The comparative
   likelihoods are not p-values and are not Fisher-combined: independent
   measurements multiply their likelihood ratios, so the joint value is
   L_tot = 1 / (1 + Π I_i), computed in jointComparativeLikelihood() from
   ln I_i directly (a single L_i of exactly 1 or 0 cannot break it).

   Fisher's method, for the range-based p-values:
     χ² = −2 Σ ln(pᵢ),  distributed as chi-square with 2k degrees of
     freedom, k = number of p-values combined.
   Because the degrees of freedom are always even, the survival
   function (the combined p-value) has an exact closed form — no
   incomplete-gamma approximation needed:
     p = e^(−χ²/2) × Σ_{i=0}^{k−1} (χ²/2)^i / i!
   Only measurements currently selected (post-filter, post-dedup — the
   same active set kendallTauB uses) and carrying a value for the
   requested field contribute; k is reported alongside the result
   since it's often smaller than n.
   ══════════════════════════════════════════════ */

function fisherCombinedP(data, field = "pAgr") {
  const ps = data
    .map(m => m[field])
    .filter(p => typeof p === "number" && Number.isFinite(p) && p > 0 && p <= 1);

  const k = ps.length;
  if (k === 0) return { p: null, k: 0, chiSq: null };

  const chiSq  = -2 * ps.reduce((sum, p) => sum + Math.log(p), 0);
  const halfX  = chiSq / 2;

  // Exact survival function of chi-square with 2k degrees of freedom:
  // sum the Poisson-type series term by term (term_i = halfX^i / i!)
  // rather than computing halfX^i and i! separately, to stay numerically
  // stable for larger k.
  let term = 1;   // i = 0 term
  let sum  = term;
  for (let i = 1; i <= k - 1; i++) {
    term *= halfX / i;
    sum  += term;
  }
  const p = Math.exp(-halfX) * sum;

  return { p, k, chiSq };
}

/* ══════════════════════════════════════════════
   FORMATTING
   ══════════════════════════════════════════════ */

/* Joint comparative likelihood of GR against SPD for the selected
   measurements: L_tot = 1 / (1 + Π I_i), with ln I_i =
   (χ²_GR − χ²_SPD) / 2 and χ² = (G_obs − G_pred)² / (σ_obs² + σ_pred²).
   Returns { L, k, lnI, log10I }; L is null when nothing is selected. */
function jointComparativeLikelihood(data) {
  const k = data.length;
  if (k === 0) return { L: null, k: 0, lnI: null, log10I: null };
  let lnI = 0;
  data.forEach(m => {
    const chiGR  = (m.ob - GR_VALUE) ** 2 / (m.sd ** 2 + GR_SIGMA_PRED ** 2);
    const chiSPD = (m.ob - m.pr)     ** 2 / (m.sd ** 2 + SPD_SIGMA_PRED ** 2);
    lnI += (chiGR - chiSPD) / 2;
  });
  // 1/(1+e^x), written so it neither overflows (x large) nor loses the tail
  const L = lnI > 700 ? Math.exp(-lnI) : 1 / (1 + Math.exp(lnI));
  return { L, k, lnI, log10I: lnI / Math.LN10 };
}

/* ΠI (the product of the likelihood ratios) as text: a plain number near 1, otherwise mantissa × power of ten. */
function formatProductI(j) {
  if (j.L === null) return "—";
  const e = j.log10I;
  if (Math.abs(e) < 3) return Math.exp(j.lnI).toPrecision(3);
  let ex = Math.floor(e), man = Math.pow(10, e - ex);
  if (man.toFixed(2) === "10.00") { man = 1; ex += 1; }
  return `${man.toFixed(2)} × 10${toSuperscript(ex)}`;
}

/* The odds of the joint likelihood as text (L ≥ 0.5: GR is not beaten). */
function formatJointOdds(j) {
  if (j.L === null) return "—";
  return j.L >= 0.5 ? "no advantage over GR" : formatOdds(j.L);
}

/* The joint comparative likelihood as one line: its value, the odds and ΠI. */
function formatJointLikelihood(j) {
  if (j.L === null) return "—";
  return `${formatP(j.L)}  ·  odds ${formatJointOdds(j)}  ·  ΠI = ${formatProductI(j)}  ·  n=${j.k}`;
}

/* Observed value as text: rows with an "obDec" field keep their trailing zero(s), e.g. 6.67260
   (a JSON number cannot carry them). */
function formatObserved(m) { return m.obDec ? m.ob.toFixed(m.obDec) : String(m.ob); }

function toSuperscript(n) {
  const map = { "0":"⁰","1":"¹","2":"²","3":"³","4":"⁴","5":"⁵","6":"⁶","7":"⁷","8":"⁸","9":"⁹","-":"⁻" };
  return String(n).split("").map(c => map[c] || c).join("");
}

function formatP(p) {
  if (p === null || isNaN(p)) return "—";
  // Only a value too small for a double (below ~1e-300) is shown as a bound;
  // everything else is displayed at full three-digit precision.
  if (p < 1e-300) return "< 10⁻³⁰⁰";
  if (p < 0.001) {
    // toExponential handles mantissa rounding (e.g. 9.996e-5 -> 1.00e-4)
    const [man, exp] = p.toExponential(2).split("e");
    return `${man} × 10${toSuperscript(parseInt(exp, 10))}`;
  }
  return p.toFixed(6);
}

function formatOdds(p) {
  if (p === null || isNaN(p) || p < 0) return "—";
  if (p < 1e-300) return "> 1 in 10³⁰⁰";
  if (p === 0) return "—";
  if (p >= 0.5) return "< 2 : 1";
  const odds = 1 / p;
  // A double carries ~15-16 significant digits, so very large odds are
  // shown in scientific notation instead of with meaningless trailing digits.
  if (odds >= 1e15) {
    const [man, exp] = odds.toExponential(2).split("e");
    return `1 in ${man} × 10${toSuperscript(parseInt(exp, 10))}`;
  }
  return "1 in " + Math.round(odds).toLocaleString("en-US");
}

/* Percent agreement between two values A and B: min(A,B) / max(A,B) × 100,
   i.e. the smaller value divided by the larger. This is the Excel
   workbook's own definition (accuracy = A/B with A < B), it is
   symmetric in A and B, and a single division introduces less
   rounding error than 1 − |A−B|/A. */
function agreementPercent(a, b) {
  return (Math.min(a, b) / Math.max(a, b)) * 100;
}

/* Accuracy as a percentage with enough decimals to show at least two
   significant digits of the shortfall from 100 % (so 99.999955 is not
   rounded to 100.0000). */
function formatAccuracy(acc) {
  const shortfall = 100 - acc;
  if (!(shortfall > 0)) return "100";
  const decimals = Math.min(10, Math.max(2, Math.ceil(-Math.log10(shortfall)) + 1));
  return acc.toFixed(decimals);
}

/* ══════════════════════════════════════════════
   STATS DISPLAY
   ══════════════════════════════════════════════ */

function updateStats() {
  const data = getActiveData();
  const s    = kendallTauB(data);

  document.getElementById("s-n").textContent    = s.n;

  // Show tau_b+ and, when it differs, the adjusted next-higher tau-a
  // that actually feeds the z-score (see kendallTauB's "Significance"
  // comment for why these can differ).
  if (s.tau !== null) {
    const hasTies = (s.T1 + s.T2) > 0;
    if (hasTies && s.adjustedTau !== s.tau) {
      document.getElementById("s-tau").textContent =
        `τ-b+: ${s.tau.toFixed(5)} / τ-a: ${s.adjustedTau.toFixed(5)}`;
    } else {
      document.getElementById("s-tau").textContent = `τ-b+: ${s.tau.toFixed(5)}`;
    }
  } else {
    document.getElementById("s-tau").textContent = "—";
  }

  document.getElementById("s-z").textContent    = s.z    !== null ? s.z.toFixed(4)   : "—";
  document.getElementById("s-p").textContent    = formatP(s.p);
  document.getElementById("s-odds").textContent = formatOdds(s.p);
  document.getElementById("s-cd").textContent   = (s.C !== undefined) ? `${s.C} – ${s.D}` : "—";
  const elTies = document.getElementById("s-ties");
  if (elTies) {
    if (s.T1 !== undefined) {
      elTies.textContent = `${s.T1} pred / ${s.T2} obs`;
    } else {
      elTies.textContent = "—";
    }
  }

  // Standard tau-b (joint ties dropped) with its own z / p / odds, for comparison.
  const elStd = document.getElementById("s-tau-std");
  if (elStd) {
    if (s.tauStd !== null) {
      const tauPart = (s.adjustedTauStd !== s.tauStd)
        ? `τ-b: ${s.tauStd.toFixed(5)} / τ-a: ${s.adjustedTauStd.toFixed(5)}`
        : `τ-b: ${s.tauStd.toFixed(5)}`;
      elStd.textContent = `${tauPart}  ·  z ${s.zStd.toFixed(4)}  ·  p ${formatP(s.pStd)}  ·  odds ${formatOdds(s.pStd)}`;
    } else {
      elStd.textContent = "—";
    }
  }

  // Average agreement of the current selection: mean over measurements of
  // min/max × 100 between observed and predicted (SPD) or observed and
  // 6.6743 (GR).
  const elAvgS = document.getElementById("s-avg-spd");
  const elAvgG = document.getElementById("s-avg-gr");
  if (elAvgS && elAvgG) {
    if (data.length > 0) {
      const mean = f => data.reduce((a, m) => a + f(m), 0) / data.length;
      elAvgS.textContent = formatAccuracy(mean(m => agreementPercent(m.pr, m.ob))) + " %";
      elAvgG.textContent = formatAccuracy(mean(m => agreementPercent(GR_VALUE, m.ob))) + " %";
    } else {
      elAvgS.textContent = elAvgG.textContent = "—";
    }
  }

  // Letter sequence: each experiment gets a unique letter A, B, C, …
  // assigned in order of predicted value (ties in prediction get consecutive
  // letters since they are different experiments).
  // The observed hierarchy is then displayed as those letters in observed order,
  // with parentheses around groups of observation-tied entries.
  const elSeq = document.getElementById("s-seq");
  if (elSeq) {
    if (data.length >= 2 && data.length <= 26) {
      // Sort by pr first, then by ob as tiebreaker, to get a stable ordering
      const sorted = [...data].sort((a, b) => a.pr - b.pr || a.ob - b.ob);
      // Assign a unique letter to every experiment
      sorted.forEach((m, i) => { m._letter = String.fromCharCode(65 + i); });
      // Sort by observed value to build the hierarchy string
      const byObs = [...sorted].sort((a, b) => a.ob - b.ob);
      // Build sequence: obs-tied groups in parentheses, others space-separated
      let seq = "";
      byObs.forEach((m, i) => {
        const prevOb = i > 0 ? byObs[i-1].ob : null;
        const nextOb = i < byObs.length - 1 ? byObs[i+1].ob : null;
        const tiedWithPrev = prevOb !== null && Math.abs(m.ob - prevOb) < 1e-9;
        const tiedWithNext = nextOb !== null && Math.abs(m.ob - nextOb) < 1e-9;
        if (!tiedWithPrev && tiedWithNext) seq += "(";
        seq += m._letter;
        if (tiedWithPrev && !tiedWithNext) seq += ") ";
        else if (!tiedWithPrev && !tiedWithNext) seq += " ";
      });
      elSeq.textContent = seq.trim();
    } else if (data.length > 26) {
      elSeq.textContent = "(too many elements for letter display)";
    } else {
      elSeq.textContent = "—";
    }
  }

  // Fisher-combined p-value from each selected measurement's own
  // "agreement in value" p (field pAgr) — independent of, and shown
  // alongside, the rank-correlation p above. Not every measurement
  // carries a pAgr, so k (measurements actually combined) is reported
  // next to n (measurements selected) whenever they differ.
  const fisher = fisherCombinedP(data, "pAgr");
  const elPFisher = document.getElementById("s-p-fisher");
  if (elPFisher) {
    if (fisher.p !== null) {
      const countNote = fisher.k !== data.length ? `n=${fisher.k} of ${data.length} selected` : `n=${fisher.k}`;
      elPFisher.textContent = `${formatP(fisher.p)}  ·  odds ${formatOdds(fisher.p)}  ·  ${countNote}`;
    } else {
      elPFisher.textContent = "— (no selected measurement has an agreement p-value)";
    }
  }

  // Joint COMPARATIVE likelihood: independent measurements multiply their
  // likelihood ratios, L_tot = 1/(1 + Π I_i) (see jointComparativeLikelihood).
  // Not a p-value, so it is not Fisher-combined.
  const jointComp = jointComparativeLikelihood(data);
  const elPFisherComp = document.getElementById("s-p-fisher-comp");
  if (elPFisherComp) {
    elPFisherComp.textContent = jointComp.L !== null ? formatJointLikelihood(jointComp) : "— (no measurement selected)";
  }

  drawChart(data);
}

/* ══════════════════════════════════════════════
   CHART
   ══════════════════════════════════════════════
   The canvas height is controlled in CSS (a fixed 2:1 aspect ratio —
   see #meta-canvas in g-value-meta-analysis.html), so
   the chart keeps a screenshot-friendly shape at any window width
   instead of stretching into a very wide, flat strip. Everything below
   simply draws into whatever size the canvas ends up with.             */

// Two views of the same data (the user switches with the buttons above the chart):
//   "gap"      – predicted value as a ring, observed value as a dot, a thin
//                line for the gap between them and a soft band for the SD
//   "residual" – observed − predicted; the horizontal line is the prediction,
//                the dot's height is the gap and the whisker is the SD
let chartMode = "gap";

// Error bars / bands are for observed values only. A prediction's own
// uncertainty (±0.000228) is about the size of its marker and is not drawn.
const CHART_NOTES = {
  gap:      "G in 10⁻¹¹ m³ kg⁻¹ s⁻². Ordered by predicted value. The band is the standard deviation of the observed value; the line is the gap between observed and predicted. Predictions have no error bars: their uncertainty (±0.000228) is about the size of the ring. Bands longer than the chart are cut at its edge.",
  residual: "Observed minus predicted, in 10⁻¹¹ m³ kg⁻¹ s⁻². Ordered by predicted value. The horizontal line is the prediction; the whisker is the standard deviation of the observed value. Predictions have no error bars: their uncertainty (±0.000228) is about the width of the line. Whiskers longer than the chart are cut at its edge."
};

const CHART_KEYS = {
  gap: [
    ['<span class="key-ring"></span>', "Predicted"],
    ['<span class="key-dot"></span>', "Observed"],
    ['<span class="key-line"></span>', "Gap"],
    ['<span class="key-band"></span>', "±SD"]
  ],
  residual: [
    ['<span class="key-zero"></span>', "Prediction"],
    ['<span class="key-dot"></span>', "Observed − predicted"],
    ['<span class="key-whisker"></span>', "±SD"]
  ]
};

function updateChartKey() {
  const key  = document.getElementById("chart-legend");
  const note = document.getElementById("chart-note");
  if (key)  key.innerHTML = CHART_KEYS[chartMode].map(([sw, t]) => `<span class="chart-key-item">${sw}${t}</span>`).join("");
  if (note) note.textContent = CHART_NOTES[chartMode];
  [["gap", "mode-gap"], ["residual", "mode-res"]].forEach(([mode, id]) => {
    const b = document.getElementById(id);
    if (!b) return;
    b.classList.toggle("active", chartMode === mode);
    b.setAttribute("aria-pressed", String(chartMode === mode));
  });
}

function buildChartModes() {
  [["gap", "mode-gap"], ["residual", "mode-res"]].forEach(([mode, id]) => {
    const b = document.getElementById(id);
    if (!b) return;
    b.addEventListener("click", () => {
      chartMode = mode;
      updateChartKey();
      drawChart(getActiveData());
    });
  });
  updateChartKey();
}

// A tick step that gives at most about ten labelled lines.
function niceStep(range) {
  return [0.0005, 0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1].find(q => range / q <= 10) || 1;
}

function drawChart(data) {
  const canvas = document.getElementById("meta-canvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  // ── Chart always renders on a fixed white background (as in the paper),
  // so ink colors are always the dark-on-white variants.
  const C_BG        = "#ffffff";
  const C_TICK_TEXT = "#44525f";
  const C_GRID      = "#e3e7ec";
  const C_AXIS      = "#7c8b94";
  const C_LABEL     = "#2c3a4a";
  const C_PRED      = "#2F6F8F";   // predicted: blue
  const C_OBS       = "#B4561B";   // observed: orange
  const C_WHISKER   = "#7A3510";   // SD whisker (residual view)

  // ── Canvas sizing — always use actual CSS pixel size × dpr for crispness
  const dpr = Math.round(window.devicePixelRatio || 1);
  const rect = canvas.getBoundingClientRect();
  const W    = Math.round(rect.width);
  const H    = Math.round(rect.height);
  canvas.width  = W * dpr;
  canvas.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);

  if (data.length === 0) {
    ctx.fillStyle    = C_TICK_TEXT;
    ctx.font         = "13px Arial";
    ctx.textAlign    = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("No measurements selected", W / 2, H / 2);
    return;
  }

  const residual = chartMode === "residual";
  const sorted = [...data].sort((a, b) => a.pr - b.pr || a.ob - b.ob);

  // Vertical range. Short SDs (< 0.01) widen the axis so their bars fit;
  // longer ones are cut at the plot edge so one very imprecise value cannot
  // flatten the chart.
  let minV, maxV;
  if (!residual) {
    const vals = sorted.flatMap(d => [d.pr, d.ob, ...(d.sd < 0.01 ? [d.ob - d.sd, d.ob + d.sd] : [])]);
    minV = Math.min(...vals) - 0.0006;
    maxV = Math.max(...vals) + 0.0006;
  } else {
    const res = sorted.flatMap(d => {
      const r = d.ob - d.pr;
      return [r, ...(d.sd < 0.01 ? [r - d.sd, r + d.sd] : [])];
    });
    const m = Math.max(...res.map(Math.abs)) * 1.1 || 0.001;
    minV = -m; maxV = m;
  }

  const fmtTick = t => residual
    ? (t > 1e-12 ? "+" : t < -1e-12 ? "−" : "") + Math.abs(t).toFixed(4)
    : t.toFixed(4);

  // Bottom margin is sized to the longest rotated material label, so
  // long pairs (e.g. Dy₆Fe₂₃–Dy₆Fe₂₃) are never clipped no matter how
  // short or tall the canvas is.
  const LABEL_ANGLE = Math.PI * 55 / 180;
  const LABEL_PX    = 11;   // x-axis material-pair labels
  const TICK_PX     = 11;   // y-axis value labels
  const RING_R      = 5;    // predicted ring radius
  const DOT_R       = 3.8;  // observed dot radius
  const BAND_W      = 8;    // SD band width
  const CAP         = 4;    // whisker cap half-width
  ctx.font = `${LABEL_PX}px Arial`;
  const maxLabelW = Math.max(...sorted.map(d => ctx.measureText(d.pair).width));
  const labelDrop = Math.ceil(maxLabelW * Math.sin(LABEL_ANGLE) + LABEL_PX * Math.cos(LABEL_ANGLE));

  // Left margin must fit the widest y tick label ("+0.0050") plus its gap.
  ctx.font = `${TICK_PX}px monospace`;
  const tickW = Math.ceil(ctx.measureText("+0.0050").width);
  const PL = Math.max(62, tickW + 18), PR = 18, PT = 18;
  const PB = Math.max(62, labelDrop + 18);
  const pw = W - PL - PR;
  const ph = H - PT - PB;

  // Keep the first and last points off the axis and the right edge, so no marker is cut.
  const XPAD = 14;
  const xOf = i => PL + XPAD + (sorted.length < 2 ? (pw - 2 * XPAD) / 2 : (i / (sorted.length - 1)) * (pw - 2 * XPAD));
  const yOf = v => PT + ph - ((v - minV) / (maxV - minV)) * ph;

  // y-axis grid lines and tick labels
  const step = niceStep(maxV - minV);
  const k0 = Math.ceil(minV / step - 1e-9), k1 = Math.floor(maxV / step + 1e-9);
  for (let k = k0; k <= k1; k++) {
    const t = k * step;
    const y = Math.round(yOf(t)) + 0.5;   // half-pixel for crisp lines
    ctx.strokeStyle = C_GRID;
    ctx.lineWidth   = 1;
    ctx.beginPath(); ctx.moveTo(PL, y); ctx.lineTo(PL + pw, y); ctx.stroke();
    ctx.fillStyle    = C_TICK_TEXT;
    ctx.font         = `${TICK_PX}px monospace`;
    ctx.textAlign    = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(fmtTick(t), PL - 5, y);
  }

  // axes
  ctx.strokeStyle = C_AXIS;
  ctx.lineWidth   = 1.5;
  ctx.beginPath(); ctx.moveTo(PL + 0.5, PT); ctx.lineTo(PL + 0.5, PT + ph); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(PL, PT + ph + 0.5); ctx.lineTo(PL + pw, PT + ph + 0.5); ctx.stroke();

  // x-axis labels (rotated)
  ctx.fillStyle    = C_LABEL;
  ctx.font         = `${LABEL_PX}px Arial`;
  ctx.textBaseline = "top";
  sorted.forEach((d, i) => {
    ctx.save();
    ctx.translate(xOf(i), PT + ph + 6);
    ctx.rotate(-LABEL_ANGLE);
    ctx.textAlign = "right";
    ctx.fillText(d.pair, 0, 0);
    ctx.restore();
  });

  const disc = (x, y, r) => { ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); };

  // Everything below is clipped to the plot area, so long bands and whiskers
  // are cut at its edge.
  ctx.save();
  ctx.beginPath(); ctx.rect(PL, PT, pw, ph); ctx.clip();

  if (!residual) {
    // 1. SD band behind the dot
    ctx.fillStyle = "rgba(180,86,27,0.28)";
    sorted.forEach((d, i) => {
      const y0 = yOf(d.ob + d.sd), y1 = yOf(d.ob - d.sd);
      ctx.fillRect(xOf(i) - BAND_W / 2, y0, BAND_W, y1 - y0);
    });
    // 2. the gap: a thin dotted line from the prediction to the observation
    ctx.strokeStyle = "rgba(180,86,27,0.9)";
    ctx.lineWidth   = 1.6;
    ctx.lineCap     = "round";
    ctx.setLineDash([0.1, 3.6]);
    sorted.forEach((d, i) => {
      ctx.beginPath(); ctx.moveTo(xOf(i), yOf(d.pr)); ctx.lineTo(xOf(i), yOf(d.ob)); ctx.stroke();
    });
    ctx.setLineDash([]);
    ctx.lineCap     = "butt";
    // 3. predicted rings, then observed dots on top
    ctx.lineWidth = 2;
    sorted.forEach((d, i) => {
      disc(xOf(i), yOf(d.pr), RING_R);
      ctx.fillStyle = C_BG; ctx.fill();
      ctx.strokeStyle = C_PRED; ctx.stroke();
    });
    ctx.fillStyle = C_OBS;
    sorted.forEach((d, i) => { disc(xOf(i), yOf(d.ob), DOT_R); ctx.fill(); });
  } else {
    // 1. the prediction is the zero line
    ctx.strokeStyle = C_PRED;
    ctx.lineWidth   = 2;
    ctx.beginPath(); ctx.moveTo(PL, yOf(0)); ctx.lineTo(PL + pw, yOf(0)); ctx.stroke();
    // 2. SD whiskers with caps
    ctx.strokeStyle = C_WHISKER;
    ctx.lineWidth   = 1.5;
    sorted.forEach((d, i) => {
      const x = xOf(i), r = d.ob - d.pr;
      const y0 = yOf(r + d.sd), y1 = yOf(r - d.sd);
      ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x, y1); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x - CAP, y0); ctx.lineTo(x + CAP, y0); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x - CAP, y1); ctx.lineTo(x + CAP, y1); ctx.stroke();
    });
    // 3. observed − predicted dots on top
    ctx.fillStyle = C_OBS;
    sorted.forEach((d, i) => { disc(xOf(i), yOf(d.ob - d.pr), DOT_R + 0.4); ctx.fill(); });
  }
  ctx.restore();
}

/* ══════════════════════════════════════════════
   FILTER BUTTONS
   ══════════════════════════════════════════════ */

function buildFilters() {
  const wrap = document.getElementById("filter-btns");
  if (!wrap) return;

  FILTERS.forEach(f => {
    const btn = document.createElement("button");
    btn.className    = "filter-btn";
    btn.textContent  = f.label;
    btn.dataset.key  = f.key;

    // Show filters that are enabled by default as active
    if (activeFilters.has(f.key)) {
      btn.classList.add("active");
    }

    btn.addEventListener("click", () => {
      if (activeFilters.has(f.key)) {
        activeFilters.delete(f.key);
        btn.classList.remove("active");
      } else {
        activeFilters.add(f.key);
        btn.classList.add("active");
      }
      updateStats();
      renderCards();
    });

    wrap.appendChild(btn);
  });
}

/* ══════════════════════════════════════════════
   MEASUREMENT CARDS
   ══════════════════════════════════════════════ */

// The composition switch shown at the top of the speculative category.
function buildSpeculativeSwitch() {
  const box = document.createElement("div");
  box.className = "spec-switch";
  box.innerHTML = `
    <div class="spec-switch-label">Pontikis (1971) composition</div>
    <div class="spec-switch-btns" role="radiogroup" aria-label="Pontikis (1971) composition">
      ${Object.entries(SPECULATIVE_GROUPS).map(([key, g]) => `
        <button type="button" role="radio"
                class="spec-switch-btn${key === speculativeMode ? " active" : ""}"
                aria-checked="${key === speculativeMode}"
                data-mode="${key}">${g.label}</button>`).join("")}
    </div>
    <p class="spec-switch-note">${SPECULATIVE_GROUPS[speculativeMode].note}
      The two readings are mutually exclusive, so only one can be selected at a time.</p>`;

  box.querySelectorAll(".spec-switch-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      if (btn.dataset.mode !== speculativeMode) setSpeculativeMode(btn.dataset.mode);
    });
  });
  return box;
}

function renderCards() {
  const wrap = document.getElementById("meas-lists");
  if (!wrap) return;
  wrap.innerHTML = "";

  CATEGORIES.forEach(cat => {
    const items = META_DATA.filter(cat.fn);
    if (!items.length) return;

    // Entries the user can actually toggle (locked speculative entries
    // are excluded, so "Select all" never turns on both compositions).
    const selectable = items.filter(m => !isSpeculativeLocked(m));
    const allOn = selectable.length > 0 && selectable.every(m => activeIds.has(m.id));

    // Category group wrapper with border
    const group = document.createElement("div");
    group.className = "meas-cat-group";

    const hdr = document.createElement("div");
    hdr.className = "meas-cat-hdr";
    hdr.innerHTML = `
      <div class="meas-cat-title">
        <div class="meas-cat-dot" style="background:${cat.color};"></div>
        ${cat.title}
        <span style="font-weight:400;">(${items.length})</span>
      </div>
      <button class="meas-sel-all" data-cat="${cat.key}">
        ${allOn ? "Deselect all" : "Select all"}
      </button>`;

    hdr.querySelector(".meas-sel-all").addEventListener("click", () => {
      const shouldTurnOn = !selectable.every(m => activeIds.has(m.id));
      selectable.forEach(m => shouldTurnOn ? activeIds.add(m.id) : activeIds.delete(m.id));
      updateStats();
      renderCards();
    });

    group.appendChild(hdr);

    if (cat.key === "speculative") group.appendChild(buildSpeculativeSwitch());

    const body = document.createElement("div");
    body.className = "meas-cat-body";
    group.appendChild(body);

    wrap.appendChild(group);

    // Cards
    items.forEach(m => {
      const locked   = isSpeculativeLocked(m);
      const active   = activeIds.has(m.id) && !locked;
      const filtered = isFilteredOut(m);
      const withinSPD = agreesWithinErrors(m.ob, m.sd, m.pr, SPD_SIGMA_PRED);
      const withinGR  = agreesWithinErrors(m.ob, m.sd, GR_VALUE, GR_SIGMA_PRED);
      const acc      = formatAccuracy(agreementPercent(m.ob, m.pr));
      const detOpen  = openDetails.has(m.id);

      const card = document.createElement("div");
      card.className = `meas-card${active ? " active" : ""}${filtered ? " filtered" : ""}${locked ? " locked" : ""}`;

      card.innerHTML = `
        <div class="meas-row">
          <div class="meas-chk${active ? " on" : ""}">✓</div>
          <div class="meas-info">
            <div class="meas-name">${m.label}</div>
            <div class="meas-meta">${m.pair} &middot; ${m.year} &middot; ${TYPE_LABELS[m.type]}${filtered ? " &middot; <em>filtered out</em>" : ""}${locked ? " &middot; <em>switch composition to use</em>" : ""}</div>
          </div>
          <div class="meas-toggle">${detOpen ? "▲" : "▼"}</div>
        </div>
        <div class="meas-detail${detOpen ? " open" : ""}">
          <strong>Material pair:</strong> ${m.pair}<br>
          <strong>SPD predicted:</strong> ${m.pr.toFixed(6)}<br>
          <strong>Observed:</strong> ${formatObserved(m)} ± ${m.sd}<br>
          <strong>SPD accuracy:</strong> ${acc}%<br>
          <strong>Setup:</strong> ${SCALE_LABELS[m.scale] || m.scale}<br>
          <strong>SPD agrees within margins of error:</strong>
            <span class="${withinSPD ? "meas-within-yes" : "meas-within-no"}">${withinSPD ? "Yes" : "No"}</span><br>
          <strong>GR agrees within margins of error:</strong>
            <span class="${withinGR ? "meas-within-yes" : "meas-within-no"}">${withinGR ? "Yes" : "No"}</span><br>
          <strong>Range-based p-value:</strong> ${m.pAgr !== undefined ? formatP(m.pAgr) : "not available (outside 6.666–6.676 null range, or not yet computed)"}<br>
          <strong>Comparative likelihood (GR vs. SPD):</strong> ${m.pComp !== undefined ? formatP(m.pComp) : "not available (not yet computed)"}${m.note ? `<br><strong>Note:</strong> ${m.note}` : ""}
        </div>`;

      // Toggle active on row click (locked speculative entries ignore it —
      // the composition switch is what turns them on)
      card.querySelector(".meas-row").addEventListener("click", () => {
        if (locked) return;
        activeIds.has(m.id) ? activeIds.delete(m.id) : activeIds.add(m.id);
        updateStats();
        renderCards();
      });

      // Toggle detail on arrow click
      card.querySelector(".meas-toggle").addEventListener("click", e => {
        e.stopPropagation();
        openDetails.has(m.id) ? openDetails.delete(m.id) : openDetails.add(m.id);
        renderCards();
      });

      body.appendChild(card);
    });
  });
}

/* ══════════════════════════════════════════════
   BOOT
   ══════════════════════════════════════════════ */

window.addEventListener("resize", () => drawChart(getActiveData()));

fetch("data/g-value-meta-analysis-data.json")
  .then(response => response.json())
  .then(data => {
    META_DATA = data.measurements;

    // Default selection: every category not excluded by type, minus the
    // speculative composition that is switched off by default — the two
    // readings of Pontikis (1971) are mutually exclusive and must never
    // both start out selected.
    const lockedAtStart = new Set(
      Object.entries(SPECULATIVE_GROUPS)
        .filter(([key]) => key !== SPECULATIVE_DEFAULT_MODE)
        .flatMap(([, g]) => g.ids)
    );
    activeIds = new Set(
      META_DATA
        .filter(m => !DEFAULT_EXCLUDED_TYPES.has(m.type) && !lockedAtStart.has(m.id))
        .map(m => m.id)
    );

    buildFilters();
    buildChartModes();
    renderCards();
    updateStats();
  })
  .catch(error => {
    console.error("Could not load meta-analysis data:", error);
    const list = document.getElementById("meas-lists");
    if (list) {
      list.innerHTML =
        "Could not load measurement data. Make sure g-value-meta-analysis-data.json is in the data/ folder alongside the HTML files.";
    }
  });