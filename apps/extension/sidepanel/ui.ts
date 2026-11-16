/**
 * DOM rendering for the Quill side panel.
 *
 * Plain DOM is used deliberately: it is deterministic, needs no JSX transform,
 * and is straightforward to exercise in happy-dom. The panel never imports a
 * model or makes a network call; its rewrite area shows the literal
 * "AI not connected" defined by the store.
 */
import type { Issue, ScoreSet, WritingGoals } from '@quill/core';
import {
  AI_NOT_CONNECTED,
  CATEGORIES,
  clampPercent,
  dailyWordProgress,
  formatReadingTime,
  visibleIssues,
  weeklyWordTotal,
  type CategoryFilter,
  type SidepanelState,
  type SidepanelStore,
} from './store';

type SelectGoal = Exclude<keyof WritingGoals, 'dailyWordGoal'>;
type ScoreKey = keyof ScoreSet;

interface GoalOption {
  value: string;
  label: string;
}

const GOAL_OPTIONS: Record<SelectGoal, GoalOption[]> = {
  formality: [
    { value: 'casual', label: 'Casual' },
    { value: 'neutral', label: 'Neutral' },
    { value: 'formal', label: 'Formal' },
  ],
  audience: [
    { value: 'general', label: 'General' },
    { value: 'business', label: 'Business' },
    { value: 'academic', label: 'Academic' },
    { value: 'technical', label: 'Technical' },
  ],
  domain: [
    { value: 'general', label: 'General' },
    { value: 'academic', label: 'Academic' },
    { value: 'business', label: 'Business' },
    { value: 'creative', label: 'Creative' },
    { value: 'technical', label: 'Technical' },
  ],
  intent: [
    { value: 'inform', label: 'Inform' },
    { value: 'persuade', label: 'Persuade' },
    { value: 'tellStory', label: 'Tell a story' },
    { value: 'describe', label: 'Describe' },
    { value: 'convince', label: 'Convince' },
  ],
  tone: [
    { value: 'general', label: 'General' },
    { value: 'knowledgeable', label: 'Knowledgeable' },
    { value: 'confident', label: 'Confident' },
    { value: 'friendly', label: 'Friendly' },
  ],
};

const SELECT_GOALS: readonly SelectGoal[] = ['formality', 'audience', 'domain', 'intent', 'tone'];
const SCORE_KEYS: readonly ScoreKey[] = ['overall', 'clarity', 'engagement', 'delivery'];
const GOAL_LABELS: Record<SelectGoal, string> = {
  formality: 'Formality',
  audience: 'Audience',
  domain: 'Domain',
  intent: 'Intent',
  tone: 'Tone',
};

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function section(title: string, id?: string): HTMLElement {
  const wrap = element('section', 'quill-section');
  if (id) wrap.id = id;
  wrap.append(element('h2', 'quill-section-title', title));
  return wrap;
}

function labelRow(labelText: string, control: HTMLElement): HTMLLabelElement {
  const row = element('label', 'quill-row');
  row.append(document.createTextNode(`${labelText} `), control);
  return row;
}

function selectFor(goal: SelectGoal): HTMLSelectElement {
  const select = element('select');
  select.id = `quill-goal-${goal}`;
  select.dataset.goal = goal;
  for (const option of GOAL_OPTIONS[goal]) {
    const el = element('option');
    el.value = option.value;
    el.textContent = option.label;
    select.append(el);
  }
  return select;
}

function buildIssueCard(issue: Issue, store: SidepanelStore): HTMLElement {
  const card = element('article', 'quill-issue-card');
  card.dataset.ruleId = issue.ruleId;
  card.dataset.start = String(issue.start);
  card.dataset.end = String(issue.end);

  const head = element('div', 'quill-issue-head');
  head.append(
    element('span', 'quill-issue-title', issue.title),
    element('span', 'quill-issue-category', issue.category),
  );

  const message = element('p', 'quill-issue-message', issue.message);
  const original = element('code', 'quill-issue-original', issue.original);

  let suggestions: HTMLElement | undefined;
  if (issue.replacements.length > 0) {
    suggestions = element('div', 'quill-issue-suggestions');
    suggestions.append(element('span', 'quill-suggestions-label', 'Suggestions: '));
    for (const replacement of issue.replacements) {
      const chip = element(
        'button',
        'quill-issue-suggestion',
        replacement.label ?? replacement.value,
      );
      chip.type = 'button';
      chip.dataset.value = replacement.value;
      chip.addEventListener('click', () => store.acceptIssue(issue, replacement.value));
      suggestions.append(chip);
    }
  }

  const actions = element('div', 'quill-issue-actions');
  const accept = element('button', 'quill-issue-accept', 'Accept');
  accept.type = 'button';
  accept.dataset.action = 'accept';
  accept.addEventListener('click', () => store.acceptIssue(issue, issue.replacements[0]?.value));

  const ignore = element('button', 'quill-issue-ignore', 'Ignore');
  ignore.type = 'button';
  ignore.dataset.action = 'ignore';
  ignore.addEventListener('click', () => store.ignoreIssue(issue));
  actions.append(accept, ignore);

  card.append(head, message, original);
  if (suggestions) card.append(suggestions);
  card.append(actions);
  return card;
}

/**
 * Build the side-panel DOM inside `root`, bind it to `store`, and subscribe to
 * state changes. Returns an unsubscribe function that detaches the listener.
 */
export function renderSidepanel(root: HTMLElement, store: SidepanelStore): () => void {
  root.replaceChildren();

  const panel = element('div', 'quill-panel');
  root.append(panel);

  const header = element('header', 'quill-header');
  header.append(
    element('h1', 'quill-title', 'Quill'),
    element('p', 'quill-subtitle', 'Private, offline writing insights'),
  );
  panel.append(header);

  // Text used for checks and insights. It follows the active editor by default;
  // typing here turns this box into an explicit override.
  const textSection = section('Your text');
  textSection.append(
    element(
      'p',
      'quill-text-help',
      'Quill follows the active editor automatically. Type here to check your own text instead.',
    ),
  );
  const text = element('textarea', 'quill-text');
  text.id = 'quill-text';
  text.placeholder = 'Paste the text you want Quill to check…';
  text.rows = 4;
  text.addEventListener('input', () => store.setText(text.value));
  const checkButton = element('button', 'quill-check-button', 'Check text');
  checkButton.type = 'button';
  checkButton.id = 'quill-check-button';
  checkButton.addEventListener('click', () => {
    void store.check();
  });
  textSection.append(text, checkButton);
  panel.append(textSection);

  // Score dials.
  const scoreSection = section('Scores', 'quill-scores');
  const dials = element('div', 'quill-dials');
  const dialValues: Record<ScoreKey, HTMLElement> = {
    clarity: element('span'),
    engagement: element('span'),
    delivery: element('span'),
    overall: element('span'),
  };
  for (const key of SCORE_KEYS) {
    const dial = element('div', `quill-dial quill-dial--${key}`);
    dial.dataset.score = key;
    const value = dialValues[key];
    value.className = 'quill-dial-value';
    value.id = `quill-score-${key}`;
    value.textContent = '—';
    dial.append(element('span', 'quill-dial-label', key), value);
    dials.append(dial);
  }
  scoreSection.append(dials);
  panel.append(scoreSection);

  // Tone.
  const toneSection = section('Tone', 'quill-tone-section');
  const toneLabel = element('div', 'quill-tone-label', '—');
  toneLabel.id = 'quill-tone-label';
  const toneConfidence = element('div', 'quill-tone-confidence', '');
  toneConfidence.id = 'quill-tone-confidence';
  const toneEvidence = element('div', 'quill-tone-evidence', '');
  toneEvidence.id = 'quill-tone-evidence';
  toneSection.append(toneLabel, toneConfidence, toneEvidence);
  panel.append(toneSection);

  // Analytics.
  const analytics = section('Analytics', 'quill-analytics');
  const statsList = element('dl', 'quill-stats');
  const statWords = element('dd', undefined, '0');
  statWords.id = 'quill-stat-words';
  const statCharacters = element('dd', undefined, '0');
  statCharacters.id = 'quill-stat-characters';
  const statSentences = element('dd', undefined, '0');
  statSentences.id = 'quill-stat-sentences';
  const statReading = element('dd', undefined, '0 min');
  statReading.id = 'quill-stat-reading-time';
  const goalProgress = element('dd', undefined, '0%');
  goalProgress.id = 'quill-goal-progress';
  const goalAdherence = element('dd', undefined, '0%');
  goalAdherence.id = 'quill-goal-adherence';
  const statRows: Array<[string, HTMLElement]> = [
    ['Words', statWords],
    ['Characters', statCharacters],
    ['Sentences', statSentences],
    ['Reading time', statReading],
    ['Daily goal', goalProgress],
    ['Goal adherence', goalAdherence],
  ];
  for (const [label, value] of statRows) {
    statsList.append(element('dt', undefined, label), value);
  }
  analytics.append(statsList);

  // Persisted activity summary (weekly words, streak, today). These come from
  // ANALYTICS_RESULT or the optional `analytics` on INSIGHTS_RESULT.
  const activityList = element('dl', 'quill-stats quill-activity');
  activityList.id = 'quill-analytics-summary';
  const weeklyWords = element('dd', undefined, '0');
  weeklyWords.id = 'quill-analytics-weekly';
  const dayStreak = element('dd', undefined, '0');
  dayStreak.id = 'quill-analytics-streak';
  const todayWords = element('dd', undefined, '0');
  todayWords.id = 'quill-analytics-today';
  const activityRows: Array<[string, HTMLElement]> = [
    ['Words this week', weeklyWords],
    ['Day streak', dayStreak],
    ['Words today', todayWords],
  ];
  for (const [label, value] of activityRows) {
    activityList.append(element('dt', undefined, label), value);
  }
  analytics.append(activityList);
  panel.append(analytics);

  // Goals.
  const goalsSection = section('Goals', 'quill-goals');
  const goalSelects: Record<SelectGoal, HTMLSelectElement> = {
    formality: selectFor('formality'),
    audience: selectFor('audience'),
    domain: selectFor('domain'),
    intent: selectFor('intent'),
    tone: selectFor('tone'),
  };
  for (const goal of SELECT_GOALS) {
    const select = goalSelects[goal];
    select.addEventListener('change', () => {
      store.setGoal(goal, select.value as WritingGoals[SelectGoal]);
    });
    goalsSection.append(labelRow(GOAL_LABELS[goal], select));
  }
  const dailyGoal = element('input', 'quill-goal-number');
  dailyGoal.type = 'number';
  dailyGoal.min = '1';
  dailyGoal.id = 'quill-goal-daily-word-goal';
  dailyGoal.dataset.goal = 'dailyWordGoal';
  dailyGoal.addEventListener('change', () => {
    const parsed = Number.parseInt(dailyGoal.value, 10);
    if (Number.isFinite(parsed) && parsed > 0) store.setGoal('dailyWordGoal', parsed);
  });
  goalsSection.append(labelRow('Daily word goal', dailyGoal));
  panel.append(goalsSection);

  // Category filters + issue cards.
  const issuesSection = section('Issues', 'quill-issues');
  const issueCount = element('span', 'quill-issue-count', '0');
  issueCount.id = 'quill-issue-count';
  const issuesTitle = issuesSection.querySelector('.quill-section-title');
  if (issuesTitle) issuesTitle.append(document.createTextNode(' '), issueCount);

  const filters = element('div', 'quill-filters');
  filters.id = 'quill-filters';
  filters.setAttribute('role', 'group');
  filters.setAttribute('aria-label', 'Filter issues by category');
  const filterButtons: Array<{ category: CategoryFilter; button: HTMLButtonElement }> = [];
  const allCategories: CategoryFilter[] = ['all', ...CATEGORIES];
  for (const category of allCategories) {
    const button = element('button', 'quill-filter', category === 'all' ? 'All' : category);
    button.type = 'button';
    button.dataset.category = category;
    button.addEventListener('click', () => store.setCategory(category));
    filters.append(button);
    filterButtons.push({ category, button });
  }

  const issueList = element('div', 'quill-issue-list');
  issueList.id = 'quill-issue-list';
  issuesSection.append(filters, issueList);
  panel.append(issuesSection);

  // Full rewrite (the only AI seam; offline by design).
  const rewrite = section('Full rewrite', 'quill-rewrite');
  const rewriteResult = element('div', 'quill-ai-note', AI_NOT_CONNECTED);
  rewriteResult.id = 'quill-rewrite-result';
  rewrite.append(
    element('p', 'quill-rewrite-help', 'Full-sentence rewriting is unavailable offline.'),
  );
  rewrite.append(rewriteResult);
  panel.append(rewrite);

  function paint(state: SidepanelState): void {
    const { insights, goals } = state;

    for (const key of SCORE_KEYS) {
      const raw = insights?.scores[key];
      const value = raw === undefined ? '—' : String(Math.round(raw));
      dialValues[key].textContent = value;
      const dial = dialValues[key].closest('.quill-dial');
      if (dial instanceof HTMLElement && raw !== undefined) {
        dial.style.setProperty('--score', String(Math.max(0, Math.min(100, raw))));
      }
    }

    toneLabel.textContent = insights?.tone.label ?? '—';
    toneConfidence.textContent = insights
      ? `Confidence: ${Math.round(insights.tone.confidence * 100)}%`
      : '';
    toneEvidence.textContent = insights?.tone.evidence.length
      ? `Evidence: ${insights.tone.evidence.join(', ')}`
      : '';

    const stats = insights?.stats ?? null;
    statWords.textContent = String(stats?.words ?? 0);
    statCharacters.textContent = String(stats?.characters ?? 0);
    statSentences.textContent = String(stats?.sentences ?? 0);
    statReading.textContent = formatReadingTime(stats?.readingMinutes ?? 0);
    goalProgress.textContent = `${Math.round(dailyWordProgress(stats, goals))}%`;
    goalAdherence.textContent = `${Math.round(clampPercent(insights?.goalAdherence ?? 0))}%`;

    const activity = state.analytics;
    weeklyWords.textContent = String(weeklyWordTotal(activity));
    dayStreak.textContent = String(
      activity && Number.isFinite(activity.streak) ? activity.streak : 0,
    );
    todayWords.textContent = String(
      activity && Number.isFinite(activity.todayWords) ? activity.todayWords : 0,
    );

    // Never overwrite a control the user is currently editing. Background
    // repaints (CHECK_RESULT / INSIGHTS_RESULT) can land mid-typing; without
    // this guard the goal controls snap back to the stored value.
    for (const goal of SELECT_GOALS) {
      const select = goalSelects[goal];
      if (document.activeElement !== select && select.value !== goals[goal]) {
        select.value = goals[goal];
      }
    }
    const dailyValue = String(goals.dailyWordGoal);
    if (document.activeElement !== dailyGoal && dailyGoal.value !== dailyValue) {
      dailyGoal.value = dailyValue;
    }

    if (document.activeElement !== text && text.value !== state.text) text.value = state.text;

    for (const { category, button } of filterButtons) {
      const active = category === state.activeCategory;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    }

    issueCount.textContent = String(state.issues.length);
    issueList.replaceChildren();
    const shown = visibleIssues(state);
    if (shown.length === 0) {
      issueList.append(element('p', 'quill-empty', 'No issues to show.'));
    } else {
      for (const issue of shown) issueList.append(buildIssueCard(issue, store));
    }

    rewriteResult.textContent = AI_NOT_CONNECTED;
  }

  const unsubscribe = store.subscribe(paint);
  paint(store.getState());
  return unsubscribe;
}
