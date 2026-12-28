import { JSDOM } from "jsdom";
import { jQueryFactory } from "jquery/factory-slim";

// Parse each response in a separate inert document. No scripts or resource loading.
const window = new JSDOM("").window;
const select = jQueryFactory(window as unknown as Window);
function load(html: string) {
  const document = new window.DOMParser().parseFromString(html, "text/html");
  return (target: string | HTMLElement) =>
    typeof target === "string" ? select(target, document) : select(target);
}

export interface SessionInfo {
  authenticated: boolean;
  url: string;
  title: string;
  userName?: string;
}

export interface CourseSummary {
  id: string;
  name: string;
  url: string;
  category?: string;
}

export interface CourseActivity {
  name: string;
  type: string;
  url?: string;
  details?: string;
}

export interface CourseSection {
  title: string;
  summary?: string;
  activities: CourseActivity[];
}

export interface CourseContentResult {
  courseTitle: string;
  url: string;
  sections: CourseSection[];
  omittedEmptySections: number;
  fallbackText?: string;
}

export interface DeadlineItem {
  title: string;
  dueText?: string;
  dateTime?: string;
  course?: string;
  url?: string;
  eventType?: string;
}

export interface GradeRow {
  item: string;
  grade?: string;
  range?: string;
  percentage?: string;
  weight?: string;
  contribution?: string;
  feedback?: string;
  url?: string;
  extraColumns?: Record<string, string>;
}

export interface AssignmentDetails {
  title: string;
  course?: string;
  url: string;
  instructions?: string;
  dates: Array<{ label: string; value: string }>;
  submissionStatus: Record<string, string>;
  feedback?: string;
  attachments: Array<{ name: string; url: string }>;
}

export interface ForumDiscussionSummary {
  id: string;
  subject: string;
  author?: string;
  replies?: string;
  lastPost?: string;
  pinned?: boolean;
  url: string;
}

export interface ForumPostItem {
  id?: string;
  subject: string;
  author?: string;
  timestamp?: string;
  body: string;
  attachments: Array<{ name: string; url: string }>;
}

export interface ForumResult {
  mode: "forum" | "discussion";
  title: string;
  url: string;
  description?: string;
  discussions?: ForumDiscussionSummary[];
  posts?: ForumPostItem[];
}

export interface ReadablePageResult {
  title: string;
  url: string;
  text: string;
  truncated: boolean;
  links: Array<{ text: string; url: string }>;
  resourceFiles?: Array<{ name: string; url: string }>;
  externalUrls?: string[];
}

function cleanText(input: string | undefined | null): string {
  return (input ?? "").replace(/\s+/g, " ").trim();
}

function toAbsoluteUrl(href: string | undefined, baseUrl: string): string | undefined {
  if (!href) return undefined;
  const trimmed = href.trim();
  if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("javascript:")) {
    return undefined;
  }
  try {
    const url = new URL(trimmed, baseUrl);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return undefined;
    for (const key of ["sesskey", "token", "access_token", "wstoken"]) url.searchParams.delete(key);
    return url.href;
  } catch {
    return undefined;
  }
}

function scoreCourseName(name: string): number {
  const truncatedPenalty = name.endsWith("...") || name.endsWith("…") ? -1000 : 0;
  return name.length + truncatedPenalty;
}

/**
 * Checks whether the current URL/HTML represents a login or SSO page.
 */
function isLoginUrl(url: string, expectedOrigin?: string): boolean {
  try {
    const parsed = new URL(url);
    if (expectedOrigin && parsed.origin !== expectedOrigin) {
      return true;
    }
    if (/\/login(\/|$)/i.test(parsed.pathname)) {
      return true;
    }
  } catch {
    return true;
  }

  return false;
}

export function isLoginPage(url: string, html: string, expectedOrigin?: string): boolean {
  return isLoginUrl(url, expectedOrigin) || hasLoginForm(load(html));
}

function hasLoginForm($: ReturnType<typeof load>) {
  return (
    $("form#login").length > 0 ||
    $('form[action*="login/index.php"]').length > 0 ||
    ($('input[name="username"]').length > 0 && $('input[name="password"]').length > 0) ||
    $("body#page-login-index").length > 0
  );
}

/**
 * Detects Moodle authentication status and logged-in user display name.
 */
export function detectSessionInfo(
  url: string,
  html: string,
  expectedOrigin?: string
): SessionInfo {
  const $ = load(html);
  const title = cleanText($("title").first().text());

  if (isLoginUrl(url, expectedOrigin) || hasLoginForm($)) {
    return { authenticated: false, url, title };
  }

  const loginPromptText = cleanText($(".usermenu, .logininfo").text());
  const hasExplicitLoggedOutCue =
    /you are not logged in/i.test(loginPromptText) ||
    $('.usermenu a[href*="login/index.php"], .logininfo a[href*="login/index.php"]').length > 0;

  if (hasExplicitLoggedOutCue) {
    return { authenticated: false, url, title };
  }

  const rawUserId = $("body").attr("data-userid")?.trim();
  const hasRealUserId = Boolean(rawUserId && /^\d+$/.test(rawUserId) && Number(rawUserId) > 1);

  const hasAuthMarker =
    $('a[href*="logout.php"]').length > 0 ||
    $('a[href*="/user/profile.php"]').length > 0 ||
    hasRealUserId ||
    $("body#page-my-index").length > 0;

  const userNameCandidates = [
    cleanText($(".usermenu .usertext").first().text()),
    cleanText($(".usermenu .userbutton .usertext").first().text()),
    cleanText($('a[href*="/user/profile.php"]').first().text()),
    cleanText($(".logininfo a").first().text()),
  ].filter((v) => v && !/^log\s*in$/i.test(v));

  return {
    authenticated: hasAuthMarker,
    url,
    title,
    userName: userNameCandidates[0],
  };
}

/**
 * Extracts deduplicated enrolled courses from Moodle dashboard or /my/courses.php HTML.
 */
export function parseCourses(html: string, baseUrl: string): CourseSummary[] {
  const $ = load(html);
  const byId = new Map<string, CourseSummary>();

  $("a[href]").each((_, el) => {
    const href = $(el).attr("href");
    const absUrl = toAbsoluteUrl(href, baseUrl);
    if (!absUrl) return;

    let parsed: URL;
    try {
      parsed = new URL(absUrl);
    } catch {
      return;
    }

    if (parsed.origin !== new URL(baseUrl).origin) return;
    if (!/\/course\/view\.php$/i.test(parsed.pathname)) return;
    const courseId = parsed.searchParams.get("id");
    if (!courseId || !/^\d+$/.test(courseId)) return;

    const clone = $(el).clone();
    clone.find(".sr-only, .visually-hidden, .accesshide, img").remove();

    const candidateNames = [
      cleanText($(el).attr("title")),
      cleanText($(el).attr("aria-label")),
      cleanText($(el).find(".multiline").first().text()),
      cleanText(clone.text()),
      cleanText($(el).text()),
    ].filter((n) => n && !/^course\s*(image|name)$/i.test(n));

    if (candidateNames.length === 0) return;

    candidateNames.sort((a, b) => scoreCourseName(b) - scoreCourseName(a));
    const name = candidateNames[0];

    const card = $(el).closest(
      ".course-listitem, .coursebox, .dashboard-card, [data-region='course-content'], li"
    );
    const category = cleanText(
      card.find(".coursecategory, .categoryname, [data-region='course-category']").first().text()
    );

    const canonicalUrl = `${parsed.origin}${parsed.pathname}?id=${courseId}`;
    const existing = byId.get(courseId);
    if (!existing || scoreCourseName(name) > scoreCourseName(existing.name)) {
      byId.set(courseId, {
        id: courseId,
        name,
        url: canonicalUrl,
        ...(category ? { category } : {}),
      });
    }
  });

  return Array.from(byId.values());
}

/**
 * Extracts sections and activities from a Moodle course page (/course/view.php?id=...).
 */
export function parseCourseContent(
  html: string,
  pageUrl: string,
  options?: {
    includeEmptySections?: boolean;
    sectionFilter?: string;
    typeFilter?: string;
  }
): CourseContentResult {
  const $ = load(html);
  const courseTitle =
    cleanText($(".page-header-headings h1, #page-header h1, h1").first().text()) ||
    cleanText($("title").first().text());

  const includeEmpty = options?.includeEmptySections ?? false;
  const sectionNeedle = options?.sectionFilter?.trim().toLowerCase();
  const typeNeedle = options?.typeFilter?.trim().toLowerCase();

  const sections: CourseSection[] = [];
  let omittedEmptySections = 0;

  const sectionNodes = $(
    ".course-content li.section.main, .course-content [data-for='section'], #region-main li.section"
  );

  sectionNodes.each((_, secEl) => {
    const $sec = $(secEl);
    const titleEl = $sec
      .find(".sectionname, h3.sectionname, .section-title, [data-for='section_title']")
      .first();
    const titleClone = titleEl.clone();
    titleClone.find(".sr-only, .visually-hidden, .accesshide").remove();
    const sectionTitle = cleanText(titleClone.text()) || "Untitled Section";

    if (sectionNeedle && !sectionTitle.toLowerCase().includes(sectionNeedle)) {
      return;
    }

    const summary =
      cleanText($sec.find("> .content > .summary, .summarytext").first().text()) || undefined;
    const activities: CourseActivity[] = [];

    $sec.find("li.activity, [data-for='cmitem']").each((__, actEl) => {
      const $act = $(actEl);
      const link = $act.find("a.aalink, .activityname a, .activityinstance a").first();
      const actUrl = toAbsoluteUrl(link.attr("href"), pageUrl);

      const nameEl = $act.find(".instancename, .activityname a, a.aalink").first().clone();
      nameEl.find(".accesshide, .sr-only, .visually-hidden").remove();
      const name = cleanText(nameEl.text()) || cleanText(link.text());
      if (!name) return;

      const classes = ($act.attr("class") || "").split(/\s+/);
      const modClass = classes.find((c) => c.startsWith("modtype_"));
      let type = modClass ? modClass.replace("modtype_", "") : "";
      if (!type && actUrl) {
        const match = actUrl.match(/\/mod\/([^/]+)\//);
        if (match) type = match[1];
      }
      if (!type) type = "activity";

      if (typeNeedle && type.toLowerCase() !== typeNeedle) {
        return;
      }

      const details =
        cleanText(
          $act.find(".contentafterlink, .activity-altcontent, .availabilityinfo").first().text()
        ) || undefined;

      activities.push({
        name,
        type,
        ...(actUrl ? { url: actUrl } : {}),
        ...(details ? { details } : {}),
      });
    });

    if (!includeEmpty && activities.length === 0 && !summary) {
      omittedEmptySections++;
      return;
    }

    sections.push({
      title: sectionTitle,
      ...(summary ? { summary } : {}),
      activities,
    });
  });

  if (sections.length === 0 && omittedEmptySections === 0 && !sectionNeedle && !typeNeedle) {
    const fallback = parseReadablePage(html, pageUrl, 8000);
    return {
      courseTitle,
      url: pageUrl,
      sections: [],
      omittedEmptySections: 0,
      fallbackText: fallback.text,
    };
  }

  return {
    courseTitle,
    url: pageUrl,
    sections,
    omittedEmptySections,
  };
}

const bennettDate = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
});

export function deadlineKey(item: DeadlineItem): string {
  return JSON.stringify([item.url, item.title, item.dueText, item.course, item.eventType, item.dateTime]);
}

/**
 * Extracts upcoming deadlines/events from Moodle calendar or dashboard timeline HTML.
 */
export function parseUpcomingDeadlines(html: string, pageUrl: string): DeadlineItem[] {
  const $ = load(html);
  const items: DeadlineItem[] = [];
  const seen = new Set<string>();

  const eventContainers = $(
    ".eventlist .event, .calendarwrapper .event, [data-event-id], [data-type='event'], [data-region='event-item'], [data-region='timeline-view'] .list-group-item, [data-region='event-list-item']"
  );

  eventContainers.each((_, el) => {
    const $ev = $(el);

    const titleCandidate =
      $ev.find("h3.name, .event-name, .event-name-container a, h6 a").first();
    const fallbackLink = $ev
      .find("a[data-action='view-event'], a[href*='/mod/']")
      .not(".btn, [data-action='add-submission']")
      .first();

    let rawTitle = "";
    if (titleCandidate.length > 0) {
      const clone = titleCandidate.clone();
      clone.find(".btn, .sr-only, .visually-hidden").remove();
      rawTitle = cleanText(clone.text());
    } else if (fallbackLink.length > 0) {
      rawTitle = cleanText(fallbackLink.text());
    } else {
      const clone = $ev.clone();
      clone.find(".btn, [data-action='add-submission'], .sr-only, .visually-hidden").remove();
      rawTitle = cleanText(clone.find("a").first().text());
    }

    if (!rawTitle) return;

    const courseFromLink = cleanText($ev.find("a[href*='/course/view.php']").first().text());
    const courseFromSmall = cleanText(
      $ev.find(".course-name, small.mb-0, [data-region='event-list-item'] small").first().text()
    );
    const course =
      (courseFromLink || courseFromSmall || undefined)?.replace(/\s*(?:Â)?·.*$/, "").trim() ||
      undefined;

    const timePart = cleanText(
      $ev
        .find(".date, [data-region='event-time'], time, .calendar-event-time, small.text-right, .text-muted")
        .first()
        .text()
    );

    const dateContainer = $ev.closest(
      "[data-region='event-list-content-date'], [data-region='event-list-group']"
    );
    let dateHeading = "";
    if (dateContainer.length > 0) {
      dateHeading = cleanText(
        dateContainer.find("h5, h6, [data-region='day-heading']").first().text() ||
          dateContainer.prev("h5, h6, [data-region='event-list-date']").text()
      );
      if (!dateHeading) {
        const tsAttr = dateContainer.attr("data-timestamp");
        if (tsAttr && /^\d+$/.test(tsAttr)) {
          const dt = new Date(Number(tsAttr) * 1000);
          if (!Number.isNaN(dt.getTime())) {
            dateHeading = bennettDate.format(dt);
          }
        }
      }
    }

    let dueText: string | undefined;
    if (dateHeading && timePart && !timePart.includes(dateHeading)) {
      dueText = `${dateHeading} · ${timePart}`;
    } else {
      dueText = timePart || dateHeading || undefined;
    }

    const actionLink =
      $ev.find("a[href*='/mod/']").first().attr("href") ||
      $ev.find("a.card-link").first().attr("href") ||
      titleCandidate.attr("href") ||
      fallbackLink.attr("href") ||
      $ev.find("a[href*='view.php']").not("a[href*='/course/view.php']").first().attr("href");
    const url = toAbsoluteUrl(actionLink, pageUrl);

    const eventType =
      $ev.attr("data-event-eventtype") ||
      $ev.attr("data-event-type") ||
      (/\bis due\b/i.test(rawTitle) ? "due" : undefined);

    const times = $ev.find("time[datetime]");
    const dateTime = times.length === 1 ? times.first().attr("datetime") : undefined;
    const item: DeadlineItem = {
      ...(dateTime ? { dateTime } : {}),
      title: rawTitle,
      ...(dueText ? { dueText } : {}),
      ...(course ? { course } : {}),
      ...(url ? { url } : {}),
      ...(eventType ? { eventType } : {}),
    };
    const key = deadlineKey(item);
    if (seen.has(key)) return;
    seen.add(key);
    items.push(item);
  });

  return items;
}

/**
 * Extracts grade tables from Moodle overview or user grade reports.
 */
export function parseGrades(html: string, pageUrl: string): GradeRow[] {
  const $ = load(html);
  const rows: GradeRow[] = [];

  $("table.generaltable, table#overview-grade, table.user-grade").each((_, tableEl) => {
    const $table = $(tableEl);
    const headers: string[] = [];
    $table.find("thead tr").first().find("th").each((__, th) => {
      headers.push(cleanText($(th).text()).toLowerCase());
    });

    $table.find("tbody tr").each((__, tr) => {
      const $tr = $(tr);
      if ($tr.hasClass("emptyrow")) return;

      const cells = $tr.find("th, td");
      if (cells.length === 0) return;

      const values: string[] = [];
      const cellClasses: string[] = [];
      let itemUrl: string | undefined;

      cells.each((idx, cell) => {
        const $cell = $(cell);
        if (idx === 0 && !itemUrl) {
          itemUrl = toAbsoluteUrl($cell.find("a").first().attr("href"), pageUrl);
        }
        values.push(cleanText($cell.text()));
        cellClasses.push(($cell.attr("class") || "").toLowerCase());
      });

      const item = values[0];
      if (!item) return;

      const row: GradeRow = {
        item,
        ...(itemUrl ? { url: itemUrl } : {}),
      };

      const extraColumns: Record<string, string> = {};
      for (let i = 1; i < values.length; i++) {
        const val = values[i];
        if (!val) continue;
        const header = headers[i] || `col_${i}`;
        const cls = cellClasses[i] || "";
        // Moodle's "Contribution to course total grade" is a separate column.
        if (header.includes("contribution") || cls.includes("column-contribution")) {
          row.contribution = val;
        } else if (header.includes("range") || cls.includes("column-range")) {
          row.range = val;
        } else if (header.includes("percentage") || cls.includes("column-percentage")) {
          row.percentage = val;
        } else if (header.includes("weight") || cls.includes("column-weight")) {
          row.weight = val;
        } else if (header.includes("feedback") || cls.includes("column-feedback")) {
          row.feedback = val;
        } else if (header.includes("grade") || cls.includes("column-grade")) {
          row.grade = val;
        } else {
          extraColumns[header] = val;
        }
      }

      if (Object.keys(extraColumns).length > 0) {
        row.extraColumns = extraColumns;
      }

      const hasData = Boolean(
        row.grade ||
          row.range ||
          row.percentage ||
          row.weight ||
          row.contribution ||
          row.feedback ||
          row.extraColumns
      );
      if (hasData || row.url) {
        rows.push(row);
      }
    });
  });

  return rows;
}

/**
 * Extracts structured assignment instructions, dates, status, feedback, and files.
 */
export function parseAssignmentDetails(html: string, pageUrl: string): AssignmentDetails {
  const $ = load(html);

  const title =
    cleanText($(".page-header-headings h1, #region-main h2, h1").first().text()) ||
    cleanText($("title").first().text());

  const course =
    cleanText($(".breadcrumb a[href*='/course/view.php'], .page-context-header a").first().text()) ||
    undefined;

  const introClone = $("#intro, .assignintro, .activity-description").first().clone();
  introClone.find("script, style").remove();
  const instructions = cleanText(introClone.text()) || undefined;

  const dates: Array<{ label: string; value: string }> = [];
  $(".activity-dates [data-region='activity-date'], .activity-dates div").each((_, el) => {
    const label = cleanText($(el).find("strong").first().text()).replace(/:$/, "");
    const full = cleanText($(el).text());
    if (label && full.length > label.length) {
      const value = cleanText(full.slice(full.indexOf(label) + label.length).replace(/^:/, ""));
      if (value) dates.push({ label, value });
    }
  });

  const submissionStatus: Record<string, string> = {};
  $(".submissionstatustable table tr, table.generaltable tr").each((_, tr) => {
    const th = cleanText($(tr).find("th").first().text());
    const td = cleanText($(tr).find("td").first().text());
    if (th && td) {
      submissionStatus[th] = td;
    }
  });

  const feedback =
    cleanText($(".feedback .feedbacktable, .feedbacktable").first().text()) || undefined;

  const attachments = parsePluginFileLinks($, "#region-main", pageUrl);

  return {
    title,
    ...(course ? { course } : {}),
    url: pageUrl,
    ...(instructions ? { instructions } : {}),
    dates,
    submissionStatus,
    ...(feedback ? { feedback } : {}),
    attachments,
  };
}

/**
 * Extracts forum discussions or discussion thread posts.
 */
export function parseForumPage(html: string, pageUrl: string): ForumResult {
  const $ = load(html);
  const title =
    cleanText($(".page-header-headings h1, #region-main h2, h1").first().text()) ||
    cleanText($("title").first().text());
  const description = cleanText($("#intro, .forumpost .no-overflow").first().text()) || undefined;

  const postNodes = $(".forumpost, [data-content='forum-post'], article.forum-post-container");
  if (/\/mod\/forum\/discuss\.php/i.test(pageUrl) || postNodes.length > 0) {
    const posts: ForumPostItem[] = [];
    postNodes.each((_, el) => {
      const $post = $(el);
      const id = $post.attr("data-post-id") || $post.attr("id") || undefined;
      const subject =
        cleanText($post.find("h3.h6, .subject, [data-region-content='forum-post-core-subject']").first().text()) ||
        title;
      const author = cleanText($post.find(".author a, address a, .header .author").first().text()) || undefined;
      const timestamp =
        cleanText($post.find("time, .author time, .header time").first().text()) || undefined;

      const bodyClone = $post.find(".post-content-container, .posting, .content").first().clone();
      bodyClone.find("script, style").remove();
      const body = cleanText(bodyClone.text());
      const attachments = parsePluginFileLinks($, $post, pageUrl);

      if (body || subject) {
        posts.push({
          ...(id ? { id } : {}),
          subject,
          ...(author ? { author } : {}),
          ...(timestamp ? { timestamp } : {}),
          body,
          attachments,
        });
      }
    });

    return {
      mode: "discussion",
      title,
      url: pageUrl,
      posts,
    };
  }

  const discussions: ForumDiscussionSummary[] = [];
  $("table.discussion-list tbody tr, table.forumheaderlist tbody tr").each((_, tr) => {
    const $tr = $(tr);
    const link = $tr.find("a[href*='/mod/forum/discuss.php']").first();
    const discUrl = toAbsoluteUrl(link.attr("href"), pageUrl);
    if (!discUrl) return;

    let discId = "";
    try {
      discId = new URL(discUrl).searchParams.get("d") || "";
    } catch {
      // Ignore malformed URL
    }

    const subject = cleanText(link.text());
    if (!subject) return;

    const author = cleanText($tr.find("td.author, [data-region='author'] a").first().text()) || undefined;
    const replies = cleanText($tr.find("td.replies, td.text-center").first().text()) || undefined;
    const lastPost = cleanText($tr.find("td.lastpost").first().text()) || undefined;
    const pinned = $tr.hasClass("pinned") || $tr.find("[title*='Pinned'], .fa-thumb-tack").length > 0;

    discussions.push({
      id: discId,
      subject,
      ...(author ? { author } : {}),
      ...(replies ? { replies } : {}),
      ...(lastPost ? { lastPost } : {}),
      ...(pinned ? { pinned: true } : {}),
      url: discUrl,
    });
  });

  return {
    mode: "forum",
    title,
    url: pageUrl,
    ...(description ? { description } : {}),
    discussions,
  };
}

function parsePluginFileLinks(
  $: ReturnType<typeof load>,
  scope: string | JQuery<HTMLElement>,
  pageUrl: string
): Array<{ name: string; url: string }> {
  const $scope = typeof scope === "string" ? $(scope) : scope;
  const results: Array<{ name: string; url: string }> = [];
  const seen = new Set<string>();

  const pushUrl = (rawHref: string | undefined, rawName?: string) => {
    const abs = toAbsoluteUrl(rawHref, pageUrl);
    if (!abs || !/\/pluginfile\.php\//i.test(abs)) return;
    if (seen.has(abs)) return;
    seen.add(abs);

    let fallbackName = "file";
    try {
      fallbackName = decodeURIComponent(new URL(abs).pathname.split("/").pop() || "file");
    } catch {
      // Keep fallback
    }
    results.push({
      name: cleanText(rawName) || fallbackName,
      url: abs,
    });
  };

  $scope.find("a[href*='pluginfile.php']").each((_, a) => {
    pushUrl($(a).attr("href"), $(a).text());
  });
  $scope.find("object[data*='pluginfile.php'], embed[src*='pluginfile.php'], iframe[src*='pluginfile.php'], source[src*='pluginfile.php']").each((_, el) => {
    const src = $(el).attr("data") || $(el).attr("src");
    pushUrl(src, $(el).attr("title"));
  });
  $("meta[http-equiv='refresh']").each((_, meta) => {
    const content = $(meta).attr("content") || "";
    const match = content.match(/url\s*=\s*['"]?([^'">\s]+)/i);
    if (match?.[1]) {
      pushUrl(match[1]);
    }
  });

  return results;
}

/**
 * Extracts direct downloadable pluginfile.php URLs and external URLs from Moodle resource/folder/url pages.
 */
export function parseResourceLinks(
  html: string,
  pageUrl: string
): {
  files: Array<{ name: string; url: string }>;
  externalUrls: string[];
} {
  const $ = load(html);
  const scope = $("#region-main").length > 0 ? "#region-main" : "body";
  const files = parsePluginFileLinks($, scope, pageUrl);

  const externalUrls: string[] = [];
  const seenExt = new Set<string>();
  $(`${scope} .urlworkaround a[href]`).each((_, a) => {
    const abs = toAbsoluteUrl($(a).attr("href"), pageUrl);
    if (abs && !seenExt.has(abs)) {
      seenExt.add(abs);
      externalUrls.push(abs);
    }
  });

  return { files, externalUrls };
}

/**
 * Extracts clean readable text and links from any Moodle page HTML.
 */
export function parseReadablePage(
  html: string,
  pageUrl: string,
  maxChars = 18000
): ReadablePageResult {
  const $ = load(html);
  const title =
    cleanText($(".page-header-headings h1, #page-header h1, h1").first().text()) ||
    cleanText($("title").first().text());

  const root =
    $("#region-main").length > 0
      ? $("#region-main").first().clone()
      : $("main").length > 0
      ? $("main").first().clone()
      : $("body").first().clone();

  root.find("script, style, noscript, svg, template, .sr-only, .visually-hidden").remove();

  const links: Array<{ text: string; url: string }> = [];
  const seenLinks = new Set<string>();
  root.find("a[href]").each((_, a) => {
    const abs = toAbsoluteUrl($(a).attr("href"), pageUrl);
    const text = cleanText($(a).text());
    if (!abs || !text) return;
    const key = `${text}|${abs}`;
    if (seenLinks.has(key)) return;
    seenLinks.add(key);
    links.push({ text, url: abs });
  });

  const blockTags = "p, h1, h2, h3, h4, h5, li, tr, div.summary, div.no-overflow";
  const lines: string[] = [];
  root.find(blockTags).each((_, el) => {
    if ($(el).find(blockTags).length > 0) return;
    const line = cleanText($(el).text());
    if (line) lines.push(line);
  });

  const rawText = lines.length > 0 ? lines.join("\n") : cleanText(root.text());
  const truncated = rawText.length > maxChars;
  const text = truncated ? `${rawText.slice(0, maxChars)}\n\n[Truncated]` : rawText;

  const { files, externalUrls } = parseResourceLinks(html, pageUrl);

  return {
    title,
    url: pageUrl,
    text,
    truncated,
    links: links.slice(0, 150),
    ...(files.length > 0 ? { resourceFiles: files } : {}),
    ...(externalUrls.length > 0 ? { externalUrls } : {}),
  };
}
