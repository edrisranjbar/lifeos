<template>
<main class="growth">
  <header class="hero">
    <div class="hero-copy"><span class="eyebrow">A life with intention</span><h1>Grow in every direction.</h1><p>Connect your long-term direction to the small things you do today.</p></div>
    <div class="actions"><button id="refresh" class="icon-btn" aria-label="Refresh" title="Refresh"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg></button><button id="reviewBtn" class="primary">Start a review</button></div>
  </header>
  <p id="status" role="status" aria-live="polite">Loading your growth workspace…</p>
  <section class="review-strip" aria-label="Review schedule"><span class="strip-label">Reviews</span><div id="cadences" class="cadence-list"></div></section>
  <section aria-label="Six dimensions of life" class="dimension-grid" id="dimensions"></section>
  <section class="detail" id="detail" aria-labelledby="dimensionTitle"><header class="detail-head"><div class="detail-title"><span class="detail-icon" id="dimensionIcon" aria-hidden="true"></span><div><h2 id="dimensionTitle"></h2><p id="dimensionHint"></p></div></div><button id="addPlan" class="primary">New long-term goal</button></header><div id="plans"></div></section>
  <section class="history"><header class="block-head"><h2>Review history</h2><p>A record of what changed and what comes next.</p></header><div id="history"></div></section>
  <details class="method"><summary>How progress is calculated</summary><p>SMART progress averages measurable goals. Each goal combines its recorded measures (current ÷ target) and checklist completion, equally when both exist. Goals with no measurable progress show “No measures”. Habit consistency uses eligible daily opportunities over the last seven Tehran dates, including today. Archived goals and plans are excluded. These are activity indicators, not a rating of your life.</p></details>
</main>
<dialog id="planDialog" aria-labelledby="planHeading"><form id="planForm"><header class="section-head"><h2 id="planHeading">Long-term goal</h2><button type="button" data-close aria-label="Close">✕</button></header><label>Life dimension<select id="planDimension"></select></label><label>Title<input id="planTitle" required maxlength="180" dir="auto" placeholder="What do you want to build over the next few years?"></label><label>Why this matters<textarea id="planWhy" rows="3" maxlength="3000" dir="auto"></textarea></label><div class="field-row"><label>Target date<input id="planDate" type="date"></label><label>Status<select id="planState"><option value="active">Active</option><option value="achieved">Achieved</option><option value="archived">Archived</option></select></label></div><p class="help">Connect existing records below. Create or edit them in their original workspace.</p><div id="pickers"></div><p id="planError" role="alert"></p><footer class="actions"><button type="button" data-close>Cancel</button><button class="primary" id="savePlan">Save connections</button></footer></form></dialog>
<dialog id="reviewDialog" aria-labelledby="reviewHeading"><form id="reviewForm">
  <header class="review-modal-heading"><div><span class="eyebrow">PAUSE · REFLECT · RESET</span><h2 id="reviewHeading">Life review</h2></div><button type="button" class="review-close" data-close aria-label="Close review and keep draft">✕</button></header>
  <div class="review-modal-layout">
    <aside class="review-sidebar"><div class="review-sidebar-caption"><strong id="reviewPosition">01</strong><span>/ 08 steps</span></div><nav id="reviewStepNav" aria-label="Life review steps"></nav><p class="review-sidebar-note">One dimension at a time.<br>A small, honest reflection is enough.<br><br>Your draft stays here while this page is open.</p></aside>
    <div id="reviewStage" class="review-stage">
      <section data-review-panel="0">
        <div class="review-welcome"><span class="review-welcome-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5 5-2Z"/></svg></span><span class="review-kicker">A LITTLE ROOM FOR YOURSELF</span><h3 tabindex="-1">Look back gently.<br>Move forward with intention.</h3><p>Notice what is working, make room for what matters, and leave with a small next step for each part of your life.</p><span class="review-last-date" id="reviewLastDate"></span></div>
        <h4 class="review-cadence-heading">Choose your rhythm</h4><div id="reviewCadences" role="group" aria-label="Review cadence"></div>
        <select id="cadence" aria-label="Review cadence" hidden><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option></select>
        <p class="review-quiet">You can leave a dimension blank or return to it later. Nothing is saved until you finish your review.</p>
      </section>
      <div id="reviewFields"></div>
      <section data-review-panel="7" hidden><header class="review-summary-heading"><span class="review-kicker">SMALL STEPS, A CLEARER DIRECTION</span><h3 tabindex="-1">Your next chapter.</h3><span id="reviewSummaryCadence"></span><p id="reviewSummaryCount"></p><p>Read through your reflections and next steps. Edit anything that needs another moment.</p></header><div id="reviewSummary"></div><p class="review-quiet">Your progress snapshot is captured when you save. Reflections remain optional; add at least one reflection or next step to complete a review.</p></section>
    </div>
  </div>
  <footer class="review-modal-footer"><p id="reviewError" role="alert"></p><div class="review-footer-row"><div class="review-footer-status"><span id="reviewStepLabel" aria-live="polite"></span><div id="reviewProgress" role="progressbar" aria-label="Review position" aria-valuemin="1" aria-valuemax="8" aria-valuenow="1"><span id="reviewProgressFill"></span></div></div><div class="review-footer-actions"><button type="button" id="reviewBack">← Back</button><button type="button" id="reviewNext" class="primary">Begin review →</button><button type="submit" class="primary" id="saveReview" hidden>Save review</button></div></div></footer>
</form></dialog>
</template>
