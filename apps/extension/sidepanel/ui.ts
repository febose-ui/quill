/**
 * DOM rendering for the Quill side panel.
 *
 * Plain DOM is used deliberately: it is deterministic, needs no JSX transform,
 * and is straightforward to exercise in happy-dom. The "smarter" additions
 * (prioritised issues, score bands, a summary, navigation and deterministic
 * rewrites) are all pure/local helpers; the rewrite area is the only place a
 * `Provider` is used, and it is injectable.
 */
import type { Issue, ScoreSet, WritingGoals } from '@quill/core';
import { HUMANIZE_DISCLAIMER } from '@quill/core/humanize';
import type { Provider } from '@quill/core/ai/Provider';
import { describeGoals } from '@quill/core/goals';
import {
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
import {
  buildSummary,
  formatIssuePosition,
  prioritizeIssues,
  scoreBand,
  scoreLabel,
  whyItMatters,
} from './smart';
import {
  createSmartRewriteProvider,
  REWRITE_ERROR,
  REWRITE_NO_CHANGE,
  REWRITE_PLACEHOLDER,
} from './smartRewriteProvider';
import {
  applyThemePreference,
  readThemePreference,
  type ThemePreference,
} from '@quill/extension/cards/theme';

/** Actions an issue card can invoke; the caller supplies undo bookkeeping. */
interface IssueCardActions {
  accept(issue: Issue, value: string | undefined): void;
  ignore(issue: Issue): void;
  ignoreEverywhere(issue: Issue): void;
}

type SelectGoal = Exclude<keyof WritingGoals, 'dailyWordGoal'>;
type ScoreKey = keyof ScoreSet;
type RewriteKind = 'rewrite' | 'tone';

/** Styles offered by the side-panel rewrite area. */
const REWRITE_STYLES = ['concise', 'formal', 'friendly'] as const;

/** Fallback wording when an insights payload has no AI-written disclaimer. */
const AI_WRITING_DISCLAIMER = 'Heuristic only — not proof of AI authorship.';

/** Optional dependencies, kept injectable so tests can supply a Provider. */
export interface SidepanelOptions {
  rewriteProvider?: Provider;
}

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

function labelOf(replacement: { label?: string; value: string }): string {
  return replacement.label ?? replacement.value;
}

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

function buildIssueCard(issue: Issue, cardActions: IssueCardActions): HTMLElement {
  const card = element('article', 'quill-issue-card');
  card.dataset.ruleId = issue.ruleId;
  card.dataset.start = String(issue.start);
  card.dataset.end = String(issue.end);
  card.tabIndex = -1;

  const head = element('div', 'quill-issue-head');
  head.append(
    element('span', 'quill-issue-title', issue.title),
    element('span', `quill-issue-severity quill-issue-severity--${issue.severity}`, issue.severity),
    element('span', 'quill-issue-category', issue.category),
  );

  const message = element('p', 'quill-issue-message', issue.message);
  const why = element('p', 'quill-issue-why', whyItMatters(issue));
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
      chip.setAttribute('aria-label', `Accept suggestion: ${labelOf(replacement)}`);
      chip.addEventListener('click', () => cardActions.accept(issue, replacement.value));
      suggestions.append(chip);
    }
  }

  const actions = element('div', 'quill-issue-actions');
  const accept = element('button', 'quill-issue-accept', 'Accept');
  accept.type = 'button';
  accept.dataset.action = 'accept';
  accept.setAttribute('aria-keyshortcuts', 'A');
  accept.addEventListener('click', () => cardActions.accept(issue, issue.replacements[0]?.value));

  const ignore = element('button', 'quill-issue-ignore', 'Ignore');
  ignore.type = 'button';
  ignore.dataset.action = 'ignore';
  ignore.setAttribute('aria-keyshortcuts', 'I');
  ignore.addEventListener('click', () => cardActions.ignore(issue));

  const everywhere = element('button', 'quill-issue-ignore-everywhere', 'Ignore everywhere');
  everywhere.type = 'button';
  everywhere.dataset.action = 'ignore-everywhere';
  everywhere.setAttribute('aria-keyshortcuts', 'E');
  everywhere.addEventListener('click', () => cardActions.ignoreEverywhere(issue));
  actions.append(accept, ignore, everywhere);

  // Card-scoped keyboard actions. Editing controls are never hijacked.
  card.addEventListener('keydown', (event) => {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
      return;
    }
    const key = event.key.toLowerCase();
    if (key === 'a' && issue.replacements[0]) {
      event.preventDefault();
      cardActions.accept(issue, issue.replacements[0].value);
    } else if (key === 'i') {
      event.preventDefault();
      cardActions.ignore(issue);
    } else if (key === 'e') {
      event.preventDefault();
      cardActions.ignoreEverywhere(issue);
    }
  });

  card.append(head, message, why, original);
  if (suggestions) card.append(suggestions);
  card.append(actions);
  return card;
}

/**
 * Build the side-panel DOM inside `root`, bind it to `store`, and subscribe to
 * state changes. Returns an unsubscribe function that detaches the listener.
 */
export function renderSidepanel(
  root: HTMLElement,
  store: SidepanelStore,
  options: SidepanelOptions = {},
): () => void {
  root.replaceChildren();

  const rewriteProvider =
    options.rewriteProvider ??
    createSmartRewriteProvider({
      getContext: () => {
        const state = store.getState();
        return { issues: state.issues, insights: state.insights, goals: state.goals };
      },
    });

  const panel = element('main', 'quill-panel');
  root.append(panel);

  const header = element('header', 'quill-header');
  const headingWrap = element('div', 'quill-heading');
  headingWrap.append(
    element('h1', 'quill-title', 'Quill'),
    element('p', 'quill-subtitle', 'Private, offline writing insights'),
  );
  const themeLabel = element('label', 'quill-theme-label', 'Theme ');
  const themeSelect = element('select', 'quill-theme-select');
  themeSelect.id = 'quill-theme';
  for (const [value, text] of [
    ['system', 'System'],
    ['light', 'Light'],
    ['dark', 'Dark'],
  ] as const) {
    const option = element('option', undefined, text);
    option.value = value;
    themeSelect.append(option);
  }
  themeSelect.value = readThemePreference();
  themeSelect.addEventListener('change', () =>
    applyThemePreference(themeSelect.value as ThemePreference),
  );
  themeLabel.append(themeSelect);
  header.append(headingWrap, themeLabel);
  panel.append(header);

  // At-a-glance verdict. This is the first thing a reader sees.
  const summary = element('section', 'quill-section quill-summary');
  summary.id = 'quill-summary';
  const summaryHeadline = element('div', 'quill-summary-headline', 'Waiting for text');
  summaryHeadline.id = 'quill-summary-headline';
  const summaryDetail = element('div', 'quill-summary-detail', '');
  summaryDetail.id = 'quill-summary-detail';
  summary.append(summaryHeadline, summaryDetail);
  panel.append(summary);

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
  text.addEventListener('input', () => {
    clearHumanizeStatus();
    store.setText(text.value);
  });
  const checkButton = element('button', 'quill-check-button', 'Check text');
  checkButton.type = 'button';
  checkButton.id = 'quill-check-button';
  checkButton.addEventListener('click', () => {
    void store.check();
  });
  textSection.append(text, checkButton);
  panel.append(textSection);

  // Score dials with a plain-language band under each number.
  const scoreSection = section('Scores', 'quill-scores');
  const dials = element('div', 'quill-dials');
  const dialValues: Record<ScoreKey, HTMLElement> = {
    clarity: element('span'),
    engagement: element('span'),
    delivery: element('span'),
    overall: element('span'),
  };
  const dialBands: Record<ScoreKey, HTMLElement> = {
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
    const band = dialBands[key];
    band.className = 'quill-dial-band';
    band.id = `quill-score-${key}-label`;
    band.textContent = '—';
    const ring = element('div', 'quill-dial-ring');
    ring.append(value);
    dial.append(ring, element('span', 'quill-dial-label', key), band);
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

  // AI-written signal: a local, explainable heuristic — never a claim of
  // authorship. Shown next to Tone so the two "character of the text" readouts
  // sit together.
  const aiWritten = section('AI-written signal', 'quill-ai-written');
  const aiWrittenLabel = element('div', 'quill-ai-written-label', '—');
  aiWrittenLabel.id = 'quill-ai-written-label';
  const aiWrittenLikelihood = element('div', 'quill-ai-written-likelihood', '—');
  aiWrittenLikelihood.id = 'quill-ai-written-likelihood';
  const aiWrittenBarTrack = element('div', 'quill-ai-written-bar-track');
  const aiWrittenBar = element('div', 'quill-ai-written-bar');
  aiWrittenBar.id = 'quill-ai-written-bar';
  aiWrittenBarTrack.append(aiWrittenBar);
  const aiWrittenEvidence = element('div', 'quill-ai-written-evidence');
  aiWrittenEvidence.id = 'quill-ai-written-evidence';
  const aiWrittenSummary = element('div', 'quill-ai-written-summary', '');
  aiWrittenSummary.id = 'quill-ai-written-summary';
  const aiWrittenDisclaimer = element('p', 'quill-ai-written-disclaimer', AI_WRITING_DISCLAIMER);
  aiWrittenDisclaimer.id = 'quill-ai-written-disclaimer';
  aiWritten.append(
    aiWrittenLabel,
    aiWrittenLikelihood,
    aiWrittenBarTrack,
    aiWrittenEvidence,
    aiWrittenSummary,
    aiWrittenDisclaimer,
  );
  panel.append(aiWritten);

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
  const goalsSummary = element('p', 'quill-goals-summary', '');
  goalsSummary.id = 'quill-goals-summary';
  goalsSection.append(goalsSummary);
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

  // Category filters + issue cards, now shown most-important first with
  // next/previous navigation over the visible list.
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

  const issueNav = element('div', 'quill-issue-nav');
  issueNav.id = 'quill-issue-nav';
  const prevButton = element('button', 'quill-issue-nav-button', '‹ Previous');
  prevButton.type = 'button';
  prevButton.dataset.action = 'prev-issue';
  prevButton.setAttribute('aria-label', 'Previous issue');
  const issuePosition = element('span', 'quill-issue-position', '0 of 0');
  issuePosition.id = 'quill-issue-position';
  const nextButton = element('button', 'quill-issue-nav-button', 'Next ›');
  nextButton.type = 'button';
  nextButton.dataset.action = 'next-issue';
  nextButton.setAttribute('aria-label', 'Next issue');
  issueNav.append(prevButton, issuePosition, nextButton);

  const issueList = element('div', 'quill-issue-list');
  issueList.id = 'quill-issue-list';

  // The undo bar keeps its height when empty, so accepting a fix never shifts
  // the sections below it. It is always in the DOM (never `hidden`).
  const undoBar = element('div', 'quill-undo-bar is-empty');
  undoBar.id = 'quill-undo-bar';
  undoBar.setAttribute('role', 'status');
  undoBar.setAttribute('aria-live', 'polite');
  const undoText = element('span', 'quill-undo-text');
  undoText.id = 'quill-undo-text';
  const undoButton = element('button', 'quill-undo-button', 'Undo');
  undoButton.type = 'button';
  undoButton.id = 'quill-undo-button';
  undoButton.setAttribute('aria-keyshortcuts', 'U');
  const undoDismiss = element('button', 'quill-undo-dismiss', '\u00d7');
  undoDismiss.type = 'button';
  undoDismiss.setAttribute('aria-label', 'Dismiss undo message');
  undoBar.append(undoText, undoButton, undoDismiss);
  issuesSection.append(filters, issueNav, issueList, undoBar);
  // What to fix comes before the numbers about it.
  textSection.after(issuesSection);

  interface UndoSnapshot {
    issue: Issue;
    value: string;
    index: number;
  }
  let undoSnapshot: UndoSnapshot | null = null;

  function clearUndo(): void {
    undoSnapshot = null;
    undoText.textContent = '';
    undoBar.classList.add('is-empty');
    undoButton.onclick = null;
  }

  function showUndo(snapshot: UndoSnapshot): void {
    undoSnapshot = snapshot;
    undoText.textContent = `Fixed “${snapshot.value}”.`;
    undoBar.classList.remove('is-empty');
    undoButton.onclick = () => {
      store.restoreIssue(snapshot.issue, snapshot.value, snapshot.index);
      clearUndo();
    };
  }

  undoDismiss.addEventListener('click', clearUndo);

  let currentIssues: Issue[] = [];
  let activeIndex = 0;
  let lastIssueSignature = '';

  function renderIssueList(): void {
    issuePosition.textContent = formatIssuePosition(activeIndex, currentIssues.length);
    prevButton.disabled = currentIssues.length === 0;
    nextButton.disabled = currentIssues.length === 0;
    issueList.replaceChildren();
    if (currentIssues.length === 0) {
      issueList.append(element('p', 'quill-empty', 'No issues to show.'));
      return;
    }
    for (const [index, issue] of currentIssues.entries()) {
      const card = buildIssueCard(issue, {
        accept(target, value) {
          // Accept first: its repaint clears any stale undo. Show the new undo
          // afterwards so it survives the removal of the accepted issue.
          store.acceptIssue(target, value);
          const chosen = value ?? target.replacements[0]?.value;
          if (chosen !== undefined) showUndo({ issue: target, value: chosen, index });
        },
        ignore(target) {
          clearUndo();
          store.ignoreIssue(target);
        },
        ignoreEverywhere(target) {
          clearUndo();
          store.ignoreIssueEverywhere(target);
        },
      });
      if (index === activeIndex) {
        card.classList.add('is-active');
        card.setAttribute('aria-current', 'true');
      }
      issueList.append(card);
    }
  }

  function move(step: number): void {
    if (currentIssues.length === 0) return;
    activeIndex = (activeIndex + step + currentIssues.length) % currentIssues.length;
    renderIssueList();
  }

  prevButton.addEventListener('click', () => move(-1));
  nextButton.addEventListener('click', () => move(1));
  panel.addEventListener('keydown', (event) => {
    const target = event.target;
    if (
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement
    ) {
      return;
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      move(-1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      move(1);
    } else if (event.key.toLowerCase() === 'u' && undoSnapshot) {
      event.preventDefault();
      undoButton.click();
    }
  });

  // Full rewrite. Deterministic and offline by default; a caller can inject
  // any Provider. Nothing leaves the device.
  const rewrite = section('Full rewrite', 'quill-rewrite');
  rewrite.append(
    element(
      'p',
      'quill-rewrite-help',
      'Get a cleaner version using local rules — your text never leaves this device.',
    ),
  );
  const styleRow = element('div', 'quill-rewrite-styles');
  styleRow.setAttribute('role', 'group');
  styleRow.setAttribute('aria-label', 'Rewrite style');
  let rewriteStyle: string = REWRITE_STYLES[0];
  const styleButtons: HTMLButtonElement[] = [];
  for (const style of REWRITE_STYLES) {
    const button = element('button', 'quill-rewrite-style', style);
    button.type = 'button';
    button.dataset.style = style;
    button.setAttribute('aria-pressed', String(style === rewriteStyle));
    button.addEventListener('click', () => {
      rewriteStyle = style;
      for (const candidate of styleButtons) {
        candidate.setAttribute('aria-pressed', String(candidate.dataset.style === style));
      }
    });
    styleButtons.push(button);
    styleRow.append(button);
  }
  rewrite.append(styleRow);

  const rewriteActions = element('div', 'quill-rewrite-actions');
  const runButton = element('button', 'quill-rewrite-run', 'Suggest rewrite');
  runButton.type = 'button';
  runButton.id = 'quill-rewrite-run';
  const toneButton = element('button', 'quill-rewrite-tone', 'Describe tone');
  toneButton.type = 'button';
  toneButton.id = 'quill-rewrite-tone';
  const humanizeButton = element('button', 'quill-humanize-run', 'Make it sound human');
  humanizeButton.type = 'button';
  humanizeButton.id = 'quill-humanize-run';
  rewriteActions.append(runButton, toneButton, humanizeButton);
  rewrite.append(rewriteActions);

  const rewriteResult = element('div', 'quill-ai-note', REWRITE_PLACEHOLDER);
  rewriteResult.id = 'quill-rewrite-result';
  rewriteResult.dataset.state = 'idle';
  rewriteResult.setAttribute('aria-live', 'polite');
  rewrite.append(rewriteResult);

  // Undo row for the whole-document rewrite. Kept in the DOM and only toggled
  // with `hidden` so showing it never shifts the sections below it.
  const humanizeUndoRow = element('div', 'quill-humanize-undo-row');
  humanizeUndoRow.id = 'quill-humanize-undo-row';
  humanizeUndoRow.hidden = true;
  const humanizeUndoButton = element('button', 'quill-humanize-undo', 'Undo');
  humanizeUndoButton.type = 'button';
  humanizeUndoButton.id = 'quill-humanize-undo';
  humanizeUndoRow.append(humanizeUndoButton);
  rewrite.append(humanizeUndoRow);
  panel.append(rewrite);

  let rewriteSeq = 0;
  let rewriteBusy = false;
  let lastRewriteText = store.getState().text;
  /** True while the result area is showing the humanize status, not a provider rewrite. */
  let humanizeShown = false;

  function setRewriteResult(state: string, message: string): void {
    rewriteResult.dataset.state = state;
    rewriteResult.textContent = message;
  }

  /** Render the humanize outcome in the shared result area; toggle its undo. */
  function showHumanizeStatus(changed: boolean, changeCount: number): void {
    const summary = changed
      ? `Made ${changeCount} change${changeCount === 1 ? '' : 's'}.`
      : 'No changes needed.';
    setRewriteResult(changed ? 'success' : 'idle', `${summary} ${HUMANIZE_DISCLAIMER}`);
    humanizeUndoRow.hidden = !changed;
    humanizeShown = true;
  }

  function clearHumanizeStatus(): void {
    humanizeShown = false;
    humanizeUndoRow.hidden = true;
    setRewriteResult('idle', REWRITE_PLACEHOLDER);
  }

  function setRewriteBusy(busy: boolean): void {
    rewriteBusy = busy;
    runButton.disabled = busy;
    toneButton.disabled = busy;
  }

  async function runRewrite(kind: RewriteKind): Promise<void> {
    if (rewriteBusy) return;
    const id = ++rewriteSeq;
    const rewriteText = store.getState().text;
    setRewriteBusy(true);
    setRewriteResult(
      'loading',
      kind === 'rewrite' ? 'Suggesting a cleaner version…' : 'Describing tone…',
    );
    try {
      const output =
        kind === 'rewrite'
          ? await rewriteProvider.rewrite(rewriteText, rewriteStyle)
          : await rewriteProvider.tone(rewriteText);
      if (id !== rewriteSeq) return;
      if (kind === 'rewrite' && output.trim() === rewriteText.trim()) {
        setRewriteResult('success', REWRITE_NO_CHANGE);
      } else {
        setRewriteResult('success', output);
      }
    } catch {
      if (id !== rewriteSeq) return;
      setRewriteResult('error', REWRITE_ERROR);
    } finally {
      if (id === rewriteSeq) setRewriteBusy(false);
    }
  }

  runButton.addEventListener('click', () => {
    void runRewrite('rewrite');
  });
  toneButton.addEventListener('click', () => {
    void runRewrite('tone');
  });
  humanizeButton.addEventListener('click', () => {
    void store.humanizeDocument().then((status) => {
      showHumanizeStatus(status.changed, status.changeCount);
    });
  });
  humanizeUndoButton.addEventListener('click', () => {
    void store.undoHumanize();
    clearHumanizeStatus();
  });

  function paint(state: SidepanelState): void {
    const { insights, goals } = state;
    const summaryData = buildSummary(state.issues, insights?.scores ?? null);
    summaryHeadline.textContent = summaryData.headline;
    summaryDetail.textContent = summaryData.detail;
    summary.dataset.band = summaryData.band;
    goalsSummary.textContent = `${describeGoals(goals)} Correctness checks are never weakened.`;

    for (const key of SCORE_KEYS) {
      const raw = insights?.scores[key];
      const value = raw === undefined ? '—' : String(Math.round(raw));
      dialValues[key].textContent = value;
      const dial = dialValues[key].closest('.quill-dial');
      if (dial instanceof HTMLElement) {
        dial.dataset.band = raw === undefined ? 'poor' : scoreBand(raw);
        if (raw !== undefined) {
          dial.style.setProperty('--score', String(Math.max(0, Math.min(100, raw))));
        }
      }
      dialBands[key].textContent = raw === undefined ? '—' : scoreLabel(raw ?? 0);
    }

    toneLabel.textContent = insights?.tone.label ?? '—';
    toneConfidence.textContent = insights
      ? `Confidence: ${Math.round(insights.tone.confidence * 100)}%`
      : '';
    toneEvidence.textContent = insights?.tone.evidence.length
      ? `Evidence: ${insights.tone.evidence.join(', ')}`
      : '';

    const aiWriting = insights?.aiWriting;
    const likelihoodPct = aiWriting
      ? Math.round(Math.max(0, Math.min(1, aiWriting.likelihood)) * 100)
      : null;
    aiWrittenLabel.textContent = aiWriting?.label ?? '—';
    aiWrittenLikelihood.textContent = likelihoodPct === null ? '—' : `${likelihoodPct}%`;
    aiWrittenBar.style.width = `${likelihoodPct ?? 0}%`;
    aiWrittenEvidence.replaceChildren();
    if (aiWriting) {
      for (const item of aiWriting.evidence) {
        const row = element('div', 'quill-ai-written-evidence-item');
        row.append(
          element('span', 'quill-ai-written-evidence-label', item.label),
          element('span', 'quill-ai-written-evidence-detail', item.detail),
        );
        aiWrittenEvidence.append(row);
      }
    }
    aiWrittenSummary.textContent = aiWriting?.summary ?? '';
    aiWrittenDisclaimer.textContent = aiWriting?.disclaimer || AI_WRITING_DISCLAIMER;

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
    const shown = prioritizeIssues(visibleIssues(state));
    const signature = shown.map((issue) => `${issue.ruleId}:${issue.start}:${issue.end}`).join('|');
    if (signature !== lastIssueSignature) {
      lastIssueSignature = signature;
      activeIndex = 0;
      // A fresh result invalidates an undo that pointed at old offsets.
      clearUndo();
    }
    if (activeIndex >= shown.length) activeIndex = 0;
    currentIssues = shown;
    renderIssueList();

    // A new text invalidates any in-flight or displayed rewrite result. A
    // humanize-driven text change must keep its own status message visible.
    if (state.text !== lastRewriteText) {
      lastRewriteText = state.text;
      rewriteSeq += 1;
      setRewriteBusy(false);
      if (!humanizeShown) setRewriteResult('idle', REWRITE_PLACEHOLDER);
    }
  }

  const unsubscribe = store.subscribe(paint);
  paint(store.getState());
  return unsubscribe;
}
