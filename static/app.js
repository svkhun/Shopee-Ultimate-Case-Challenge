/**
 * Shopee Smart COD Reliability Portal
 * Pure Vanilla JavaScript Client Application
 * Communicates with Python FastAPI Backend REST Endpoints
 */

// Application Global State
const appState = {
  currentTab: 'overview',
  currentDatasetFilter: 'ALL',
  selectedPhoneWindow: 'MORNING',
  latestScoringRequestId: 0,
  deliveryFeedbackPending: false
};

// =====================================================================
// 1. Multi-Page Navigation & Hash Routing
// =====================================================================

function switchTab(tabId) {
  const validTabs = ['overview', 'slide1', 'slide2', 'slide3', 'slide4', 'slide5', 'simulator', 'dataset', 'tutorial', 'team'];
  if (!validTabs.includes(tabId)) {
    tabId = 'overview';
  }

  appState.currentTab = tabId;

  // Update nav buttons and dropdown items
  document.querySelectorAll('.nav-tab-btn, .dropdown-item').forEach(btn => {
    if (btn.getAttribute('data-target') === tabId) {
      btn.classList.add('active');
    } else {
      btn.classList.remove('active');
    }
  });

  // Sync Case Slides dropdown trigger active state & label
  const isSlide = ['slide1', 'slide2', 'slide3', 'slide4', 'slide5'].includes(tabId);
  const deckTrigger = document.getElementById('nav-deck-trigger');
  const deckLabel = document.getElementById('nav-deck-label');
  if (deckTrigger) {
    if (isSlide) {
      deckTrigger.classList.add('active');
      const slideLabels = {
        slide1: 'Slide 1: Root Cause',
        slide2: 'Slide 2: 4-Tier Policy',
        slide3: 'Slide 3: Score & EasySell',
        slide4: 'Slide 4: Preferred Window',
        slide5: 'Slide 5: Financial Impact'
      };
      if (deckLabel) deckLabel.textContent = slideLabels[tabId] || 'Case Slides';
    } else {
      deckTrigger.classList.remove('active');
      if (deckLabel) deckLabel.textContent = 'Case Slides';
    }
  }

  // Close dropdown if open
  const dropdown = document.getElementById('nav-deck-dropdown');
  if (dropdown) dropdown.classList.remove('open');

  // Update section views
  document.querySelectorAll('.page-section').forEach(sec => {
    sec.classList.remove('active');
  });

  const activeSection = document.getElementById(`page-${tabId}`);
  if (activeSection) {
    activeSection.classList.add('active');
  }

  // Update URL hash
  if (window.location.hash !== `#${tabId}`) {
    history.pushState(null, '', `#${tabId}`);
  }

  window.scrollTo({ top: 0, behavior: 'smooth' });

  if (tabId === 'overview') {
    setTimeout(() => {
      if (typeof onHeroScroll === 'function') onHeroScroll();
      if (typeof initStatCounters === 'function') initStatCounters();
    }, 60);
  }
}

let deckDropdownTimer = null;

function toggleDeckDropdown(event) {
  event.stopPropagation();
  const dropdown = document.getElementById('nav-deck-dropdown');
  if (dropdown) {
    clearTimeout(deckDropdownTimer);
    dropdown.classList.toggle('open');
  }
}

function initDeckDropdownBehavior() {
  const dropdown = document.getElementById('nav-deck-dropdown');
  if (!dropdown) return;

  dropdown.addEventListener('mouseenter', () => {
    clearTimeout(deckDropdownTimer);
    dropdown.classList.add('open');
  });

  dropdown.addEventListener('mouseleave', () => {
    clearTimeout(deckDropdownTimer);
    deckDropdownTimer = setTimeout(() => {
      dropdown.classList.remove('open');
    }, 240);
  });
}

document.addEventListener('click', (e) => {
  const dropdown = document.getElementById('nav-deck-dropdown');
  if (dropdown && !dropdown.contains(e.target)) {
    clearTimeout(deckDropdownTimer);
    dropdown.classList.remove('open');
  }
});

window.addEventListener('hashchange', () => {
  const hash = window.location.hash.replace('#', '');
  switchTab(hash || 'overview');
});

// =====================================================================
// 2. Data Fetching & UI Population
// =====================================================================

async function loadEdaMetrics() {
  try {
    const res = await fetch('/api/eda/metrics');
    if (!res.ok) throw new Error('Could not load scenario');
    const data = await res.json();
    const scenario = data.slide_5_financial_impact;
    const mix = data.slide_1_root_cause;
    const millions = value => (value / 1e6).toFixed(2);
    setText('savings-scenario',
      `Assume ${millions(scenario.simulated_monthly_orders)} million monthly orders, ${mix.cod_share_of_orders_pct}% COD, ` +
      `a ${mix.cod_failed_delivery_rate_pct}% COD failure rate and ฿${scenario.cost_per_rto_parcel_thb} per return. ` +
      `If returns fell by ${scenario.target_reduction_pct}%, the estimated gross savings would be ฿${millions(scenario.estimated_monthly_savings_thb)} million a month. ` +
      'The effect on actual returns and conversion is unknown.');
  } catch (err) {
    setText('savings-scenario', 'The hypothetical savings scenario is unavailable.');
  }
}

async function loadModelSummary() {
  try {
    const res = await fetch('/api/model/summary');
    if (!res.ok) throw new Error('Failed to load model summary');
    const data = await res.json();
    const evaluation = data.evaluation;
    const matrix = evaluation.confusion_matrix;
    const failures = matrix.true_positives + matrix.false_negatives;
    const threshold = Math.round(evaluation.operating_decision_threshold * 100);
    setText('model-name', data.model_architecture);
    setText('model-roc', evaluation.roc_auc.toFixed(4));
    setText('model-ap', evaluation.pr_auc.toFixed(4));
    setText('model-brier', evaluation.brier_score.toFixed(5));
    setText('model-holdout',
      `On ${evaluation.test_sample_size.toLocaleString('en-US')} held-out synthetic COD orders, the ${threshold}% cutoff flagged ` +
      `${matrix.true_positives} of ${failures} failures and raised ${matrix.false_positives} false alarms. ` +
      'Checkout uses the adjusted score. Buyers may appear in both training and test orders.');

    // Render feature importance ranking
    const container = document.getElementById('feature-importance-container');
    if (container && data.feature_importance_top) {
      container.innerHTML = '';
      const topItems = data.feature_importance_top.slice(0, 6);
      const maxImp = Math.max(...topItems.map(i => i.importance));

      topItems.forEach(item => {
        const pct = Math.round((item.importance / maxImp) * 100);
        const readableName = item.feature
          .replace('num__', '')
          .replace('cat__', '')
          .replace(/_/g, ' ')
          .replace(/\b\w/g, l => l.toUpperCase());

        const barHtml = `
          <div class="feat-bar-row">
            <div class="feat-bar-header">
              <span class="feat-bar-name">${readableName}</span>
              <span class="mono feat-bar-val">${(item.importance * 100).toFixed(1)}%</span>
            </div>
            <div class="feat-bar-track">
              <div class="feat-bar-fill" style="width: ${pct}%;"></div>
            </div>
          </div>
        `;
        container.insertAdjacentHTML('beforeend', barHtml);
      });
    }

  } catch (err) {
    setText('model-holdout', 'Evaluation unavailable. Reload to retry.');
  }
}

// =====================================================================
// 3. Interactive Shopee Smartphone Simulation
// =====================================================================

function selectPhoneWindow(windowType, scoreNow = true) {
  if (windowType) appState.selectedPhoneWindow = windowType;
  document.querySelectorAll('.window-option-chip').forEach(chip => {
    const selected = chip.id === `chip-${windowType?.toLowerCase()}`;
    chip.classList.toggle('selected', selected);
    chip.setAttribute('aria-pressed', String(selected));
  });
  document.getElementById('input-window').checked = Boolean(windowType);
  if (scoreNow) runLiveScoring();
}

function getPolicyTier(score) {
  if (score >= 80) return { label: 'Low Risk (Grade A)', color: 'emerald' };
  if (score >= 50) return { label: 'Medium Risk (Grade B)', color: 'amber' };
  if (score >= 30) return { label: 'High Risk (Grade C)', color: 'orange' };
  return { label: 'Repeated High Risk (Grade D)', color: 'rose' };
}

function setText(id, value) {
  const element = document.getElementById(id);
  if (element) element.textContent = value;
}

function setPhoneFeedbackResult({ type = 'neutral', title, copy, status }) {
  const result = document.getElementById('phone-feedback-result');
  if (result) {
    result.className = `phone-feedback-result${type === 'neutral' ? '' : ` is-${type}`}`;
  }

  setText('phone-feedback-title', title);
  setText('phone-feedback-copy', copy);
  if (status) setText('phone-delivery-status', status);
}

function syncSimulationScore(score, consecutiveFailures, { preserveFeedback = false } = {}) {
  const normalizedScore = Number(score);
  const normalizedFailures = Number(consecutiveFailures);
  const tier = getPolicyTier(normalizedScore);

  setText('phone-policy-score', normalizedScore.toFixed(1));
  setText('phone-consecutive-failures', normalizedFailures);
  setText('sim-current-score', normalizedScore.toFixed(1));
  setText('sim-consec-fails', normalizedFailures);

  const tierBadge = document.getElementById('sim-current-tier');
  if (tierBadge) {
    tierBadge.className = `tier-badge ${tier.color}`;
    tierBadge.textContent = tier.label;
  }

  if (!preserveFeedback && !appState.deliveryFeedbackPending) {
    setPhoneFeedbackResult({
      title: 'Ready for rider outcome',
      copy: 'Choose an outcome to update the reliability score.',
      status: 'Ready to record'
    });
  }
}

function setDeliveryFeedbackLoading(isLoading) {
  document.querySelectorAll('[data-feedback-control], .simulator-controls-panel input, .preset-chip-btn, .window-option-chip, .overview-tier-detail button').forEach(button => {
    button.disabled = isLoading;
    button.setAttribute('aria-busy', String(isLoading));
  });
}

function switchPhoneView(view) {
  const checkoutView = document.getElementById('phone-view-checkout');
  const trackingView = document.getElementById('phone-view-tracking');
  const checkoutTab = document.getElementById('tab-phone-checkout');
  const trackingTab = document.getElementById('tab-phone-tracking');
  const navTitle = document.getElementById('phone-nav-title');
  const bottomBar = document.querySelector('.phone-bottom-bar');
  const scrollContainer = document.querySelector('.phone-screen-scrollable');

  if (view === 'checkout') {
    if (document.querySelector('.doorstep-action-card').hidden) runLiveScoring();
    if (checkoutView) checkoutView.style.display = 'flex';
    if (trackingView) trackingView.style.display = 'none';
    if (checkoutTab) checkoutTab.classList.add('active');
    if (trackingTab) trackingTab.classList.remove('active');
    if (navTitle) navTitle.textContent = 'Checkout';
    if (bottomBar) bottomBar.style.display = 'flex';
  } else {
    if (checkoutView) checkoutView.style.display = 'none';
    if (trackingView) trackingView.style.display = 'flex';
    if (checkoutTab) checkoutTab.classList.remove('active');
    if (trackingTab) trackingTab.classList.add('active');
    if (navTitle) navTitle.textContent = 'Simulated tracking';
    if (bottomBar) bottomBar.style.display = 'none';
  }
  if (scrollContainer) {
    scrollContainer.scrollTop = 0;
  }
}

function updateLabInputs({ preserveFeedback = false, skipScoring = false } = {}) {
  const scoreVal = document.getElementById('input-score').value;
  const successVal = document.getElementById('input-success').value;
  const consecVal = document.getElementById('input-consec').value;
  const amountVal = document.getElementById('input-amount').value;
  const distVal = document.getElementById('input-distance').value;
  const ageVal = document.getElementById('input-age').value;

  document.getElementById('val-score').textContent = scoreVal;
  document.getElementById('val-success').textContent = `${successVal}%`;
  document.getElementById('val-consec').textContent = consecVal;
  document.getElementById('val-amount').textContent = `฿${Number(amountVal).toLocaleString()}`;
  document.getElementById('val-distance').textContent = `${distVal} km`;
  document.getElementById('val-age').textContent = `${ageVal} days`;

  // Update in-phone price and doorstep cash due
  const formattedPrice = `฿${Number(amountVal).toLocaleString()}`;
  const phonePrice = document.getElementById('phone-prod-price');
  const phoneTotal = document.getElementById('phone-total-price');
  const subtotal = document.getElementById('phone-summary-subtotal');
  const summaryTotal = document.getElementById('phone-summary-total');

  if (phonePrice) phonePrice.textContent = formattedPrice;
  if (phoneTotal) phoneTotal.textContent = formattedPrice;
  if (subtotal) subtotal.textContent = formattedPrice;
  if (summaryTotal) summaryTotal.textContent = formattedPrice;

  syncSimulationScore(scoreVal, consecVal, { preserveFeedback });

  if (skipScoring) return;
  document.querySelectorAll('.preset-chip-btn').forEach(chip => chip.classList.remove('active'));
  invalidateCheckout();

  clearTimeout(window._scoringDebounce);
  window._scoringDebounce = setTimeout(runLiveScoring, 200);
}

function invalidateCheckout() {
  appState.latestScoringRequestId += 1;
  closePhoneModal();
  const button = document.getElementById('phone-checkout-btn');
  button.disabled = true;
  button.textContent = 'Scoring…';
  setText('checkout-probability', '—');
  setText('checkout-score', '—');
  setText('checkout-policy', 'Scoring this order…');
  setText('phone-intervention-box', '');
  setText('phone-cod-due', '—');
  setText('phone-cod-chip', 'Updating…');
  setText('phone-balance-label', 'Due on delivery');
  document.querySelector('.doorstep-action-card').hidden = false;
}

async function runLiveScoring() {
  clearTimeout(window._scoringDebounce);
  invalidateCheckout();
  const requestId = appState.latestScoringRequestId;
  const payload = {
    order_id: "ORD-" + Math.floor(100000 + Math.random() * 900000),
    buyer_reliability_score: parseFloat(document.getElementById('input-score').value),
    buyer_historical_success_rate: parseFloat(document.getElementById('input-success').value) / 100.0,
    buyer_consecutive_failed_cods: parseInt(document.getElementById('input-consec').value, 10),
    buyer_account_age_days: parseInt(document.getElementById('input-age').value, 10),
    buyer_phone_verified: document.getElementById('input-phone').checked ? 1 : 0,
    buyer_address_changed: document.getElementById('input-address').checked ? 1 : 0,
    order_amount_thb: parseFloat(document.getElementById('input-amount').value),
    window_selected: document.getElementById('input-window').checked ? 1 : 0,
    delivery_distance_km: parseFloat(document.getElementById('input-distance').value),
    item_category: "Electronics",
    courier_code: "Shopee_Xpress"
  };

  try {
    const res = await fetch('/api/predict/risk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    if (!res.ok) throw new Error('Scoring inference failed');
    const result = await res.json();

    if (requestId === appState.latestScoringRequestId) {
      updateSmartphoneScreen(result);
      return result;
    }

  } catch (err) {
    if (requestId === appState.latestScoringRequestId) {
      setText('checkout-policy', 'Scoring unavailable. Change an input to try again.');
      setText('phone-intervention-box', 'Unable to score the current order.');
      setText('phone-cod-chip', 'Unavailable');
      const button = document.getElementById('phone-checkout-btn');
      button.textContent = 'Retry scoring';
      button.disabled = false;
      button.onclick = runLiveScoring;
    }
  }
}

function updateSmartphoneScreen(result) {
  const box = document.getElementById('phone-intervention-box');
  const checkoutBtn = document.getElementById('phone-checkout-btn');
  const score = result.reliability_score.toFixed(1);
  const total = result.scoring_inputs.order_amount_thb;
  const deposit = result.deposit_amount_thb;
  const remaining = total - deposit;
  const pct = Math.round(result.deposit_pct * 100);
  const money = amount => `฿${amount.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  const grade = { LOW_RISK: 'a', MEDIUM_RISK: 'b', HIGH_RISK: 'c', REPEATED_HIGH_RISK: 'd' }[result.risk_tier];
  const terms = result.requires_deposit
    ? `Pay ${pct}% (${money(deposit)}) now and ${money(remaining)} on delivery, or prepay in full.`
    : grade === 'b'
      ? 'Choose a delivery window. A return could lead to a deposit on a future order.'
      : 'Standard COD. Pay the full amount on delivery.';

  setText('checkout-probability', result.predicted_failure_percentage);
  setText('checkout-score', `${score} · Grade ${grade.toUpperCase()}`);
  setText('checkout-policy', terms);

  const banner = document.createElement('div');
  banner.className = `phone-intervention-banner banner-grade-${grade}`;
  const heading = document.createElement('strong');
  heading.textContent = `${result.tier_display} · ${score}`;
  banner.append(heading, document.createTextNode(terms));
  box.replaceChildren(banner);

  const showBalance = prepaid => {
    document.querySelector('.doorstep-action-card').hidden = prepaid;
    setText('phone-balance-label', prepaid ? 'Prepaid · COD feedback unavailable'
      : appState.deliveryFeedbackPending ? 'Due on the next COD order' : 'Due on delivery');
    setText('phone-cod-due', money(prepaid ? 0 : remaining));
    setText('phone-cod-chip', prepaid ? 'Prepaid in full' : deposit
      ? `${money(deposit)} deposit credited` : 'Exact cash or QR');
  };
  const placeOrder = prepaid => {
    const amountPaid = prepaid ? total : deposit;
    showPhoneModal(
      prepaid ? 'Prepaid order simulated' : 'COD order simulated',
      `${money(amountPaid)} paid upfront. ${money(total - amountPaid)} due on delivery. No real payment was taken.`,
      () => {
        showBalance(prepaid);
        switchPhoneView('tracking');
      }
    );
  };
  if (result.requires_deposit) {
    const prepay = document.createElement('button');
    prepay.className = 'deposit-action-btn';
    prepay.textContent = `Prepay in full · ${money(total)}`;
    prepay.onclick = () => placeOrder(true);
    banner.append(prepay);
  }
  showBalance(false);
  checkoutBtn.textContent = deposit ? `Pay ${pct}% · ${money(deposit)}` : 'Place COD order';
  checkoutBtn.disabled = false;
  checkoutBtn.onclick = () => placeOrder(false);
}

let phoneModalCallback = null;

function showPhoneModal(title, message, onConfirm = null, btnText = 'Track Delivery') {
  const overlay = document.getElementById('phone-modal-overlay');
  const titleEl = document.getElementById('phone-modal-title');
  const bodyEl = document.getElementById('phone-modal-body');
  const btnEl = document.getElementById('phone-modal-btn');
  if (overlay && titleEl && bodyEl) {
    titleEl.textContent = title;
    bodyEl.textContent = message;
    phoneModalCallback = onConfirm;
    if (btnEl) btnEl.textContent = btnText;
    overlay.style.display = 'flex';
  }
}

function closePhoneModal() {
  const overlay = document.getElementById('phone-modal-overlay');
  if (overlay) {
    overlay.style.display = 'none';
  }
}

function confirmPhoneModal() {
  closePhoneModal();
  if (typeof phoneModalCallback === 'function') {
    phoneModalCallback();
    phoneModalCallback = null;
  }
}

// =====================================================================
// 4. Scenario Presets & Simulation
// =====================================================================

function applyScenarioPreset(grade) {
  // Update active chip style
  ['a', 'b', 'c', 'd'].forEach(g => {
    const chip = document.getElementById(`preset-grade-${g}`);
    if (chip) {
      if (g.toUpperCase() === grade) chip.classList.add('active');
      else chip.classList.remove('active');
    }
  });

  const scoreInput = document.getElementById('input-score');
  const successInput = document.getElementById('input-success');
  const consecInput = document.getElementById('input-consec');
  const amountInput = document.getElementById('input-amount');
  const distInput = document.getElementById('input-distance');
  const ageInput = document.getElementById('input-age');
  const phoneInput = document.getElementById('input-phone');
  const addressInput = document.getElementById('input-address');
  const windowInput = document.getElementById('input-window');

  if (grade === 'A') {
    scoreInput.value = 90;
    successInput.value = 98;
    consecInput.value = 0;
    amountInput.value = 1850;
    distInput.value = 8;
    ageInput.value = 520;
    phoneInput.checked = true;
    addressInput.checked = false;
    windowInput.checked = true;
    selectPhoneWindow('MORNING', false);
  } else if (grade === 'B') {
    scoreInput.value = 65;
    successInput.value = 87;
    consecInput.value = 0;
    amountInput.value = 2100;
    distInput.value = 14;
    ageInput.value = 240;
    phoneInput.checked = true;
    addressInput.checked = false;
    windowInput.checked = true;
    selectPhoneWindow('AFTERNOON', false);
  } else if (grade === 'C') {
    scoreInput.value = 40;
    successInput.value = 70;
    consecInput.value = 1;
    amountInput.value = 2600;
    distInput.value = 22;
    ageInput.value = 85;
    phoneInput.checked = false;
    addressInput.checked = true;
    windowInput.checked = false;
  } else if (grade === 'D') {
    scoreInput.value = 18;
    successInput.value = 38;
    consecInput.value = 3;
    amountInput.value = 3200;
    distInput.value = 28;
    ageInput.value = 45;
    phoneInput.checked = false;
    addressInput.checked = true;
    windowInput.checked = false;
  }

  if (!windowInput.checked) selectPhoneWindow(null, false);
  switchPhoneView('checkout');
  const scrollContainer = document.querySelector('.phone-screen-scrollable');
  if (scrollContainer) {
    scrollContainer.scrollTop = 0;
  }

  updateLabInputs({ skipScoring: true });
  runLiveScoring();
}

// =====================================================================
// 5. Rider Delivery Outcome Simulation (+8 / -20 Dynamic Loop)
// =====================================================================

async function handleDeliveryFeedback(eventOutcome) {
  if (appState.deliveryFeedbackPending) return;

  const currentScore = parseFloat(document.getElementById('input-score').value);
  const currentConsec = parseInt(document.getElementById('input-consec').value, 10);
  const isDelivered = eventOutcome === 'DELIVERED';

  appState.deliveryFeedbackPending = true;
  clearTimeout(window._scoringDebounce);
  invalidateCheckout();
  setDeliveryFeedbackLoading(true);
  setPhoneFeedbackResult({
    type: 'pending',
    title: 'Recording delivery outcome…',
    copy: 'Updating the shared reliability score and policy tier.',
    status: 'Updating…'
  });

  try {
    const res = await fetch('/api/orders/simulate-feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        current_score: currentScore,
        order_amount_thb: Number(document.getElementById('input-amount').value),
        current_consecutive_failed: currentConsec,
        delivery_event: eventOutcome
      })
    });

    if (!res.ok) throw new Error('Feedback transition failed');
    const data = await res.json();

    // The score control, phone drawer, and scorecard now share this response as one source of truth.
    document.getElementById('input-score').value = data.new_score;
    const failures = document.getElementById('input-consec');
    failures.max = Math.max(10, data.new_consecutive_failures);
    failures.value = data.new_consecutive_failures;
    document.querySelectorAll('.preset-chip-btn').forEach(chip => chip.classList.remove('active'));
    updateLabInputs({ preserveFeedback: true, skipScoring: true });
    await runLiveScoring();

    const scoreDelta = `${data.score_delta > 0 ? '+' : ''}${data.score_delta}`;
    setPhoneFeedbackResult({
      type: isDelivered ? 'success' : 'failure',
      title: isDelivered ? 'Delivered successfully' : 'Returned to seller',
      copy: `Buyer score ${data.old_score.toFixed(1)} → ${data.new_score.toFixed(1)}. ${data.new_tier}.`,
      status: `Recorded (${scoreDelta} pts)`
    });

    // Keep the Slide 3 scorecard in sync without interrupting the user with a browser alert.
    const logEl = document.getElementById('sim-feedback-log');
    if (logEl) {
      const timeStr = new Date().toLocaleTimeString();
      logEl.textContent = `[${timeStr}] Buyer score ${data.old_score} → ${data.new_score} (${scoreDelta} pts). ` +
        `${data.message} Before checkout adjustment: ${data.new_tier}.`;
    }

  } catch (err) {
    setText('sim-feedback-log', 'Could not record the outcome. Please try again.');
    await runLiveScoring();
    setPhoneFeedbackResult({
      type: 'error',
      title: 'Could not record the outcome',
      copy: 'The score was not changed. Please try again.',
      status: 'Update failed'
    });
  } finally {
    appState.deliveryFeedbackPending = false;
    setDeliveryFeedbackLoading(false);
  }
}

// =====================================================================
// 6. Dataset Explorer
// =====================================================================

async function filterDataset(paymentMethod) {
  appState.currentDatasetFilter = paymentMethod;

  ['all', 'cod', 'prepaid'].forEach(key => {
    const btn = document.getElementById(`btn-filter-${key}`);
    if (btn) {
      if (key.toUpperCase() === paymentMethod || (key === 'all' && paymentMethod === 'ALL')) {
        btn.classList.add('btn-primary');
        btn.classList.remove('btn-secondary');
      } else {
        btn.classList.remove('btn-primary');
        btn.classList.add('btn-secondary');
      }
    }
  });

  await refreshDatasetSample();
}

async function refreshDatasetSample() {
  const filter = appState.currentDatasetFilter;
  const tbody = document.getElementById('dataset-tbody');
  tbody.innerHTML = `<tr><td colspan="10" style="text-align:center; padding:1.5rem; color:var(--text-muted);">Fetching sample from CSV...</td></tr>`;

  try {
    let url = '/api/dataset/sample?limit=14';
    if (appState.currentDatasetFilter !== 'ALL') {
      url += `&payment_method=${appState.currentDatasetFilter}`;
    }

    const res = await fetch(url);
    if (!res.ok) throw new Error('Failed to load dataset sample');
    const data = await res.json();

    if (filter !== appState.currentDatasetFilter) return;
    tbody.innerHTML = '';
    data.records.forEach(r => {
      const isFailed = r.is_failed_delivery === 1;
      const statusColor = isFailed ? 'var(--rose)' : 'var(--emerald)';
      const statusBg = isFailed ? 'var(--rose-bg)' : 'var(--emerald-bg)';

      let tierColor = 'var(--text-secondary)';
      if (r.buyer_risk_tier === 'LOW_RISK') tierColor = 'var(--emerald)';
      else if (r.buyer_risk_tier === 'MEDIUM_RISK') tierColor = 'var(--amber)';
      else if (r.buyer_risk_tier === 'HIGH_RISK') tierColor = 'var(--orange)';
      else if (r.buyer_risk_tier === 'REPEATED_HIGH_RISK') tierColor = 'var(--rose)';

      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td class="mono" style="font-weight:600;">${r.order_id}</td>
        <td class="mono" style="color:var(--text-secondary);">${r.buyer_id}</td>
        <td><span style="color:${tierColor}; font-weight:600; font-size:0.78rem;">${r.buyer_risk_tier}</span></td>
        <td class="mono">${r.buyer_reliability_score.toFixed(1)}</td>
        <td><span class="mono" style="padding:2px 6px; border-radius:4px; background:${r.payment_method === 'COD' ? 'rgba(238,77,45,0.15)' : 'rgba(255,255,255,0.06)'}; color:${r.payment_method === 'COD' ? 'var(--shopee-orange)' : 'var(--text-secondary)'}; font-weight:600;">${r.payment_method}</span></td>
        <td class="mono">฿${r.order_amount_thb.toFixed(2)}</td>
        <td>${r.item_category}</td>
        <td class="mono" style="color:var(--text-muted);">${r.preferred_window}</td>
        <td class="mono" style="text-align:center;">${r.delivery_attempts}</td>
        <td>
          <span style="background:${statusBg}; color:${statusColor}; font-size:0.75rem; font-weight:600; padding:2px 8px; border-radius:9999px;">
            ${r.delivery_status}
          </span>
        </td>
      `;
      tbody.appendChild(tr);
    });

  } catch (err) {
    if (filter !== appState.currentDatasetFilter) return;
    tbody.innerHTML = `<tr><td colspan="10" style="text-align:center; padding:1.5rem; color:var(--rose);">Failed to retrieve records from server.</td></tr>`;
  }
}

// =====================================================================
// 7. Real-time Smartphone Clock Synchronization
// =====================================================================

function updatePhoneClock() {
  const clockEl = document.getElementById('phone-status-clock') || document.querySelector('.phone-status-time');
  const now = new Date();
  const hours = String(now.getHours()).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');

  if (clockEl) {
    clockEl.textContent = `${hours}:${minutes}`;
  }

  // Synchronize Estimated Delivery ETA in tracking view
  const etaEl = document.querySelector('.tracking-eta');
  if (etaEl) {
    const etaDate = new Date(now.getTime() + 60 * 60 * 1000);
    const etaH = String(etaDate.getHours()).padStart(2, '0');
    const etaM = String(etaDate.getMinutes()).padStart(2, '0');
    etaEl.textContent = `Est. Today, ${etaH}:${etaM}`;
  }
}

// =====================================================================
// 8. Application Initialization
// =====================================================================

document.addEventListener('DOMContentLoaded', () => {
  const initialHash = window.location.hash.replace('#', '') || 'overview';
  switchTab(initialHash);

  initDeckDropdownBehavior();
  loadEdaMetrics();
  loadModelSummary();
  applyScenarioPreset('A');
  filterDataset('ALL');

  // Start real-time phone clock
  updatePhoneClock();
  setInterval(updatePhoneClock, 1000);

  // Initialize Scroll Media Expansion Hero
  initHeroScrollExpansion();

  // Initialize Linear/Stripe Interactive Spotlight Behind Text (From Web Portfolio)
  initSpotlightCards();

  // Initialize Overview Animated Counters
  initStatCounters();
});

// =====================================================================
// 9. Scroll Media Expansion Hero (Shopee Smart Warehouse Fulfillment)
// =====================================================================

let heroScrollAnimFrame = null;
let currentHeroProgress = 0;
let targetHeroProgress = 0;

function initHeroScrollExpansion() {
  const track = document.getElementById('hero-expand-track');
  if (!track) return;

  window.addEventListener('scroll', onHeroScroll, { passive: true });
  window.addEventListener('resize', onHeroScroll, { passive: true });

  // Initial trigger
  onHeroScroll();
}

function onHeroScroll() {
  if (appState.currentTab !== 'overview') return;

  const track = document.getElementById('hero-expand-track');
  if (!track) return;

  const rect = track.getBoundingClientRect();
  const scrollableDistance = track.offsetHeight - window.innerHeight;

  if (scrollableDistance <= 0) {
    targetHeroProgress = 1;
  } else {
    // When rect.top is at top of screen minus header offset (~70px)
    const scrolled = -rect.top + 70;
    targetHeroProgress = Math.max(0, Math.min(1, scrolled / scrollableDistance));
  }

  if (!heroScrollAnimFrame) {
    heroScrollAnimFrame = requestAnimationFrame(renderHeroExpansion);
  }
}

function renderHeroExpansion() {
  heroScrollAnimFrame = null;

  // Butter-smooth lerp interpolation
  currentHeroProgress += (targetHeroProgress - currentHeroProgress) * 0.16;
  if (Math.abs(targetHeroProgress - currentHeroProgress) < 0.001) {
    currentHeroProgress = targetHeroProgress;
  }

  const p = currentHeroProgress;
  const isMobile = window.innerWidth <= 900;

  const card = document.getElementById('hero-media-card');
  const mediaImg = document.getElementById('hero-media-img');
  const overlay = document.getElementById('hero-media-overlay');
  const leftWord = document.getElementById('hero-split-left');
  const rightWord = document.getElementById('hero-split-right');
  const expandedWrapper = document.getElementById('hero-expanded-wrapper');
  const scrollPrompt = document.getElementById('hero-scroll-prompt');

  if (!card) return;

  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const availableStickyHeight = viewportHeight - 70; // 70px header offset

  // 1. Initial vs Full-Bleed Final Dimensions (100vw x 100% sticky viewport!)
  const initialW = isMobile ? Math.min(viewportWidth * 0.86, 320) : 340;
  const initialH = isMobile ? Math.min(availableStickyHeight * 0.65, 420) : 460;

  const finalW = viewportWidth;
  const finalH = availableStickyHeight;

  const cardW = initialW + (finalW - initialW) * p;
  const cardH = initialH + (finalH - initialH) * p;
  const cardRadius = Math.max(0, 22 * (1 - p));

  card.style.width = p >= 0.99 ? '100vw' : `${cardW}px`;
  card.style.height = p >= 0.99 ? `${availableStickyHeight}px` : `${cardH}px`;
  card.style.borderRadius = `${cardRadius}px`;
  card.style.border = p >= 0.96 ? 'none' : '1px solid rgba(238, 77, 45, 0.35)';
  card.style.boxShadow = p >= 0.96 ? 'none' : '0 25px 60px -12px rgba(0, 0, 0, 0.45)';

  // 2. Parallax zoom on Real Warehouse Photo (Smoothly fills full screen)
  if (mediaImg) {
    const scale = 1.15 - 0.15 * p;
    mediaImg.style.transform = `scale(${scale})`;
  }

  // 3. Dark Vignette Overlay
  if (overlay) {
    const overlayOpacity = 0.25 + 0.55 * p;
    overlay.style.opacity = overlayOpacity;
  }

  // 4. 21st.dev Title Translates Outward (Floating in FRONT of card)
  if (leftWord && rightWord) {
    const textTranslate = p * (isMobile ? 140 : 220);
    const textOpacity = Math.max(0, 1 - p * 2.2);
    leftWord.style.transform = `translateX(-${textTranslate}px)`;
    rightWord.style.transform = `translateX(${textTranslate}px)`;
    leftWord.style.opacity = textOpacity;
    rightWord.style.opacity = textOpacity;
  }

  // 6. High-Contrast Frosted Glass Card Reveal (Inside Fullscreen Warehouse)
  if (expandedWrapper) {
    const contentP = Math.max(0, Math.min(1, (p - 0.35) / 0.5));
    expandedWrapper.style.opacity = contentP;
    const translateY = (1 - contentP) * 32;
    expandedWrapper.style.transform = `translateY(${translateY}px)`;
    expandedWrapper.style.pointerEvents = contentP > 0.75 ? 'auto' : 'none';
  }

  // 7. Scroll Prompt
  if (scrollPrompt) {
    const promptOpacity = Math.max(0, 1 - p * 3.5);
    scrollPrompt.style.opacity = promptOpacity;
    scrollPrompt.style.pointerEvents = p > 0.15 ? 'none' : 'auto';
  }

  if (Math.abs(targetHeroProgress - currentHeroProgress) >= 0.001) {
    heroScrollAnimFrame = requestAnimationFrame(renderHeroExpansion);
  }
}

function smoothExpandHero() {
  const track = document.getElementById('hero-expand-track');
  if (!track) return;
  const targetY = track.offsetTop + (track.offsetHeight - window.innerHeight) * 0.95;
  window.scrollTo({ top: targetY, behavior: 'smooth' });
}

// =====================================================================
// 10. Linear/Stripe Interactive Card Spotlight (From Web Portfolio)
// Displays Smooth Diffused Spotlight Glow BEHIND Text and Letters
// =====================================================================

function initSpotlightCards() {
  if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) {
    return;
  }

  const cardSelectors = [
    '.metric-card',
    '.content-card',
    '.hero-glass-card',
    '.impact-column-card',
    '.tier-card',
    '.tracking-hero-card',
    '.phone-card',
    '.math-step-card',
    '.simulator-controls-panel',
    '.impact-item-box',
    '.math-derivation-box',
    '.team-academic-box',
    '.team-avatar-box',
    '.tier-action-box',
    '.team-succ-banner',
    '.card',
    '.table-card',
    '.paradigm-box',
    '.pipeline-step-box',
    '.deck-hub-card',
    '.overview-tier-detail',
    '.tier-mock-phone-preview',
    '.overview-tier-pill'
  ];

  const cards = document.querySelectorAll(cardSelectors.join(', '));
  cards.forEach(card => {
    card.classList.add('spotlight-card');

    card.addEventListener('pointermove', function (e) {
      const rect = card.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      card.style.setProperty('--mouse-x', `${x}px`);
      card.style.setProperty('--mouse-y', `${y}px`);
    }, { passive: true });

    card.addEventListener('pointerleave', function () {
      card.style.removeProperty('--mouse-x');
      card.style.removeProperty('--mouse-y');
    });
  });

  // Hero Split Headline Backlight (behind the letters of "Smart COD Reliability Intelligence")
  const heroSticky = document.getElementById('hero-expand-sticky');
  const heroSplitContainer = document.getElementById('hero-split-container');
  if (heroSticky && heroSplitContainer) {
    heroSticky.addEventListener('pointermove', function (e) {
      const rect = heroSplitContainer.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      heroSplitContainer.style.setProperty('--hero-mouse-x', `${x}px`);
      heroSplitContainer.style.setProperty('--hero-mouse-y', `${y}px`);
    }, { passive: true });

    heroSticky.addEventListener('pointerleave', function () {
      heroSplitContainer.style.removeProperty('--hero-mouse-x');
      heroSplitContainer.style.removeProperty('--hero-mouse-y');
    });
  }
}

// =====================================================================
// 11. Overview Interactive Features & Animated Counters
// =====================================================================

function initStatCounters() {
  const counterEls = document.querySelectorAll('.stat-number');
  if (!counterEls.length) return;

  if (!('IntersectionObserver' in window)) {
    counterEls.forEach(el => animateSingleCounter(el));
    return;
  }

  const observer = new IntersectionObserver((entries, obs) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        animateSingleCounter(entry.target);
        obs.unobserve(entry.target);
      }
    });
  }, { threshold: 0.15 });

  counterEls.forEach(el => {
    if (el.getAttribute('data-counted') !== 'true') {
      observer.observe(el);
    }
  });
}

function animateSingleCounter(el) {
  if (el.getAttribute('data-counted') === 'true') return;
  el.setAttribute('data-counted', 'true');

  const rawCount = el.getAttribute('data-count') || '0';
  const targetVal = parseFloat(rawCount);
  const prefix = el.getAttribute('data-prefix') || '';
  const suffix = el.getAttribute('data-suffix') || '';
  const decimals = parseInt(el.getAttribute('data-decimals') || '0', 10);
  const duration = 1350; // ms
  const startTime = performance.now();

  function updateCount(now) {
    const elapsed = now - startTime;
    const progress = Math.min(elapsed / duration, 1);
    // Smooth cubic ease-out curve
    const easeOut = 1 - Math.pow(1 - progress, 3);
    const currentVal = targetVal * easeOut;

    const formatted = decimals > 0 ? currentVal.toFixed(decimals) : Math.round(currentVal);
    el.textContent = `${prefix}${formatted}${suffix}`;

    if (progress < 1) {
      requestAnimationFrame(updateCount);
    } else {
      const finalFormatted = decimals > 0 ? targetVal.toFixed(decimals) : Math.round(targetVal);
      el.textContent = `${prefix}${finalFormatted}${suffix}`;
    }
  }

  requestAnimationFrame(updateCount);
}

function toggleParadigmComparison(mode) {
  const punitiveBoxes = document.querySelectorAll('.paradigm-box.punitive');
  const modernBoxes = document.querySelectorAll('.paradigm-box.modern');
  const buttons = document.querySelectorAll('.comparison-switch-btn');

  buttons.forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-mode') === mode);
  });

  const grid = document.querySelector('.paradigm-grid');
  if (grid) {
    if (mode === 'both') {
      grid.style.gridTemplateColumns = window.innerWidth > 1100 ? 'repeat(4, 1fr)' : window.innerWidth > 640 ? 'repeat(2, 1fr)' : '1fr';
    } else {
      grid.style.gridTemplateColumns = window.innerWidth > 640 ? 'repeat(2, 1fr)' : '1fr';
    }
  }

  if (mode === 'both') {
    punitiveBoxes.forEach(b => b.style.display = 'flex');
    modernBoxes.forEach(b => b.style.display = 'flex');
  } else if (mode === 'blanket') {
    punitiveBoxes.forEach(b => b.style.display = 'flex');
    modernBoxes.forEach(b => b.style.display = 'none');
  } else if (mode === 'sentinel') {
    punitiveBoxes.forEach(b => b.style.display = 'none');
    modernBoxes.forEach(b => b.style.display = 'flex');
  }
}

function selectOverviewTier(tierNum) {
  document.querySelectorAll('.overview-tier-pill').forEach(pill => {
    pill.classList.toggle('active', pill.getAttribute('data-tier') === String(tierNum));
  });

  document.querySelectorAll('.overview-tier-detail').forEach(detail => {
    detail.classList.toggle('active', detail.getAttribute('data-tier') === String(tierNum));
  });
}
