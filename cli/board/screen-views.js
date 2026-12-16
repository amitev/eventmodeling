import { highlightProblem, inspectHtml, retainHighlights } from './html-highlights.js';

const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value) => typeof value === 'string' && value.trim() !== '';
export const isWebUrl = (value) => {
  if (!text(value) || value !== value.trim()) return false;
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
};

export const isFigmaDesignUrl = (value) => {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value.trim());
    return ['http:', 'https:'].includes(url.protocol)
      && url.hostname === 'www.figma.com'
      && /^\/design(?:\/|$)/i.test(url.pathname);
  } catch {
    return false;
  }
};

export const screenViewUsesUrl = (view) => !view?.isFigmaDesign && !text(view?.html) && text(view?.url);

export const usesFigmaDesign = (elements) => elements.some((element) => element.views?.some((view) => view.isFigmaDesign === true));

export function validateViews(views, fail, path = 'views') {
  if (!Array.isArray(views)) return fail(path, 'must be a list');
  const ids = new Set();
  const names = new Set();
  views.forEach((view, i) => {
    const at = `${path}[${i}]`;
    if (!object(view)) return fail(at, 'must be an object');
    for (const key of Object.keys(view)) {
      if (!['id', 'name', 'info', 'html', 'url', 'isFigmaDesign'].includes(key)) fail(`${at}.${key}`, 'is not allowed');
    }
    if (!text(view.id) || ids.has(view.id)) fail(`${at}.id`, 'must be a unique non-empty text');
    ids.add(view.id);
    if (!text(view.name) || names.has(view.name.trim().toLowerCase())) fail(`${at}.name`, 'must be a unique non-empty name');
    names.add(view.name.trim().toLowerCase());
    if (view.info !== undefined && !text(view.info)) fail(`${at}.info`, 'must be a non-empty text');
    if (view.html !== undefined && !text(view.html)) fail(`${at}.html`, 'must be a non-empty text');
    if (view.url !== undefined && !isWebUrl(view.url)) fail(`${at}.url`, 'must be an http:// or https:// address');
    if (view.isFigmaDesign !== undefined && typeof view.isFigmaDesign !== 'boolean') fail(`${at}.isFigmaDesign`, 'must be a boolean');
  });
}

export function validateViewState(element, source, fail, path = 'screen') {
  const views = source.views ?? [];
  if (element.selectedView !== undefined && !views.some((view) => view.id === element.selectedView)) {
    fail(`${path}.selectedView`, 'must name an existing view');
  }
  if (element.viewMovieStripExclusions !== undefined) {
    const exclusions = element.viewMovieStripExclusions;
    if (!object(exclusions) || !Object.keys(exclusions).length) {
      return fail(`${path}.viewMovieStripExclusions`, 'must be a non-empty object; omit when empty');
    }
    for (const [id, value] of Object.entries(exclusions)) {
      const at = `${path}.viewMovieStripExclusions.${id}`;
      if (!views.some((view) => view.id === id)) fail(at, 'must name an existing view');
      if (value !== null && typeof value !== 'boolean') fail(at, 'must be true, false or null');
    }
  }
  if (element.viewHighlights === undefined) return;
  if (!object(element.viewHighlights) || !Object.keys(element.viewHighlights).length) {
    return fail(`${path}.viewHighlights`, 'must be a non-empty object; omit when empty');
  }
  for (const [id, highlights] of Object.entries(element.viewHighlights)) {
    const at = `${path}.viewHighlights.${id}`;
    const view = views.find((item) => item.id === id);
    const problem = highlightProblem(highlights);
    if (problem || !highlights.length) fail(at, problem ?? 'omit empty highlights');
    if (!view?.html) fail(at, 'highlights require an existing HTML view');
    if (inspectHtml(view.html, highlights).selected.length !== highlights.length) fail(at, 'highlight target is missing from the HTML');
  }
}

export const selectedScreenView = (source, instance = source) =>
  source.views?.find((view) => view.id === instance.selectedView) ?? source.views?.[0];

export const screenViewHighlights = (instance, viewId) =>
  instance.viewHighlights && Object.hasOwn(instance.viewHighlights, viewId) ? instance.viewHighlights[viewId] : [];

export const screenViewMovieStripExclusion = (instance, viewId) =>
  instance.viewMovieStripExclusions && Object.hasOwn(instance.viewMovieStripExclusions, viewId) ? instance.viewMovieStripExclusions[viewId] : null;

export const viewSummary = (source, { withUrl = false } = {}) => ({
  views: (source.views ?? []).map(({ id, name, html, url, isFigmaDesign }) => ({
    id, name, hasHtml: !!html, hasUrl: !!url, ...(withUrl && url ? { url } : {}), isFigmaDesign: isFigmaDesign === true,
  })),
});

// Mutates only instance state, never shared definitions. Used on server and board drafts.
export function reconcileScreenViews(elements, originalId, before, after) {
  const cleared = [];
  for (const element of elements) {
    if (element.id !== originalId && element.copyOf !== originalId) continue;
    if (element.selectedView !== undefined && !after.some((view) => view.id === element.selectedView)) delete element.selectedView;
    const exclusions = Object.entries(element.viewMovieStripExclusions ?? {}).filter(([id]) => after.some((view) => view.id === id));
    if (exclusions.length) element.viewMovieStripExclusions = Object.fromEntries(exclusions);
    else delete element.viewMovieStripExclusions;
    const kept = [];
    let changed = false;
    for (const [id, highlights] of Object.entries(element.viewHighlights ?? {})) {
      const previous = before.find((view) => view.id === id);
      const next = after.find((view) => view.id === id);
      const retained = next?.html ? retainHighlights(previous?.html, next.html, highlights) : [];
      if (retained.length) kept.push([id, retained]);
      if (retained.length !== highlights.length) changed = true;
    }
    if (kept.length) element.viewHighlights = Object.fromEntries(kept);
    else delete element.viewHighlights;
    if (changed) cleared.push(element.id);
  }
  return cleared;
}
