export const BACKLOG_NAME_SEGMENT_MAX_LENGTH = 40;
export const BACKLOG_RAW_TITLE_MIN_LENGTH = 3;
export const BACKLOG_RAW_TITLE_MAX_LENGTH = 160;
export const BACKLOG_FULL_TITLE_MAX_LENGTH = 255;

const STRUCTURED_BACKLOG_TITLE_RE = /^\[([^\[\]\r\n]+)\]\[([^\[\]\r\n]+)\]\s*-\s*(.+)$/;

export class BacklogNameValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BacklogNameValidationError";
  }
}

export function sanitizeBacklogNameSegment(value: string): string {
  return value.replace(/[\[\]\r\n]/g, "");
}

export function normalizeBacklogNameSegment(value: string): string {
  return sanitizeBacklogNameSegment(value).trim();
}

export function parseStructuredBacklogTitle(title: string): {
  feature: string;
  page: string;
  title: string;
} | null {
  const match = STRUCTURED_BACKLOG_TITLE_RE.exec(title.trim());
  if (!match) return null;
  const feature = match[1].trim();
  const page = match[2].trim();
  const innerTitle = match[3].trim();
  if (!feature || !page || !innerTitle) return null;
  return { feature, page, title: innerTitle };
}

function assertValidSegment(raw: string): string {
  if (/[\[\]\r\n]/.test(raw)) {
    throw new BacklogNameValidationError(
      "Feature and page cannot contain brackets or line breaks",
    );
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > BACKLOG_NAME_SEGMENT_MAX_LENGTH) {
    throw new BacklogNameValidationError(
      "Feature and page must be provided together",
    );
  }
  return trimmed;
}

export function composeBacklogTitle(
  feature: string,
  page: string,
  title: string,
): string {
  const cleanFeature = normalizeBacklogNameSegment(feature);
  const cleanPage = normalizeBacklogNameSegment(page);
  const trimmedTitle = title.trim();
  const parsed = parseStructuredBacklogTitle(trimmedTitle);
  const innerTitle =
    parsed &&
    parsed.feature.toLowerCase() === cleanFeature.toLowerCase() &&
    parsed.page.toLowerCase() === cleanPage.toLowerCase()
      ? parsed.title
      : trimmedTitle;
  return `[${cleanFeature}][${cleanPage}] - ${innerTitle}`;
}

export function resolveBacklogNameForCreate(input: {
  feature?: string | null;
  page?: string | null;
  title: string;
}): { feature: string | null; page: string | null; title: string } {
  const hasFeature =
    input.feature !== undefined &&
    input.feature !== null &&
    input.feature.trim().length > 0;
  const hasPage =
    input.page !== undefined &&
    input.page !== null &&
    input.page.trim().length > 0;

  if (hasFeature !== hasPage) {
    throw new BacklogNameValidationError(
      "Feature and page must be provided together",
    );
  }

  const trimmedTitle = input.title.trim();

  if (hasFeature && hasPage) {
    const cleanFeature = assertValidSegment(input.feature!);
    const cleanPage = assertValidSegment(input.page!);
    const composed = composeBacklogTitle(cleanFeature, cleanPage, trimmedTitle);
    const parsed = parseStructuredBacklogTitle(composed);
    if (!parsed || parsed.title.length < BACKLOG_RAW_TITLE_MIN_LENGTH) {
      throw new BacklogNameValidationError(
        `Title must be at least ${BACKLOG_RAW_TITLE_MIN_LENGTH} characters`,
      );
    }
    if (
      parsed.title.length > BACKLOG_RAW_TITLE_MAX_LENGTH ||
      composed.length > BACKLOG_FULL_TITLE_MAX_LENGTH
    ) {
      throw new BacklogNameValidationError(
        `Title must be at most ${BACKLOG_RAW_TITLE_MAX_LENGTH} characters`,
      );
    }
    return {
      feature: cleanFeature,
      page: cleanPage,
      title: composed,
    };
  }

  if (input.feature === undefined && input.page === undefined) {
    const parsed = parseStructuredBacklogTitle(trimmedTitle);
    if (
      parsed &&
      parsed.feature.length <= BACKLOG_NAME_SEGMENT_MAX_LENGTH &&
      parsed.page.length <= BACKLOG_NAME_SEGMENT_MAX_LENGTH
    ) {
      if (parsed.title.length < BACKLOG_RAW_TITLE_MIN_LENGTH) {
        throw new BacklogNameValidationError(
          `Title must be at least ${BACKLOG_RAW_TITLE_MIN_LENGTH} characters`,
        );
      }
      const composed = composeBacklogTitle(
        parsed.feature,
        parsed.page,
        parsed.title,
      );
      if (
        parsed.title.length > BACKLOG_RAW_TITLE_MAX_LENGTH ||
        composed.length > BACKLOG_FULL_TITLE_MAX_LENGTH
      ) {
        throw new BacklogNameValidationError(
          `Title must be at most ${BACKLOG_RAW_TITLE_MAX_LENGTH} characters`,
        );
      }
      return {
        feature: parsed.feature,
        page: parsed.page,
        title: composed,
      };
    }
  }

  return {
    feature: null,
    page: null,
    title: trimmedTitle,
  };
}

export function resolveBacklogNameForUpdate(
  existing: { feature: string | null; page: string | null; title: string },
  input: { feature?: string | null; page?: string | null; title?: string },
): { feature: string | null; page: string | null; title: string } {
  const hasFeatureField = input.feature !== undefined;
  const hasPageField = input.page !== undefined;

  if (hasFeatureField || hasPageField) {
    if (hasFeatureField !== hasPageField) {
      throw new BacklogNameValidationError(
        "Feature and page must be provided together",
      );
    }
    if ((input.feature === null) !== (input.page === null)) {
      throw new BacklogNameValidationError(
        "Feature and page must be provided together",
      );
    }

    const baseTitle =
      input.title !== undefined
        ? input.title.trim()
        : (parseStructuredBacklogTitle(existing.title)?.title ?? existing.title);

    if (input.feature === null && input.page === null) {
      if (baseTitle.length < BACKLOG_RAW_TITLE_MIN_LENGTH) {
        throw new BacklogNameValidationError(
          `Title must be at least ${BACKLOG_RAW_TITLE_MIN_LENGTH} characters`,
        );
      }
      if (baseTitle.length > BACKLOG_RAW_TITLE_MAX_LENGTH) {
        throw new BacklogNameValidationError(
          `Title must be at most ${BACKLOG_RAW_TITLE_MAX_LENGTH} characters`,
        );
      }
      return {
        feature: null,
        page: null,
        title: baseTitle,
      };
    }

    const cleanFeature = assertValidSegment(input.feature!);
    const cleanPage = assertValidSegment(input.page!);
    const composed = composeBacklogTitle(cleanFeature, cleanPage, baseTitle);
    const parsed = parseStructuredBacklogTitle(composed);
    if (!parsed || parsed.title.length < BACKLOG_RAW_TITLE_MIN_LENGTH) {
      throw new BacklogNameValidationError(
        `Title must be at least ${BACKLOG_RAW_TITLE_MIN_LENGTH} characters`,
      );
    }
    if (
      parsed.title.length > BACKLOG_RAW_TITLE_MAX_LENGTH ||
      composed.length > BACKLOG_FULL_TITLE_MAX_LENGTH
    ) {
      throw new BacklogNameValidationError(
        `Title must be at most ${BACKLOG_RAW_TITLE_MAX_LENGTH} characters`,
      );
    }
    return {
      feature: cleanFeature,
      page: cleanPage,
      title: composed,
    };
  }

  if (input.title !== undefined) {
    const trimmedTitle = input.title.trim();
    const parsed = parseStructuredBacklogTitle(trimmedTitle);
    if (
      parsed &&
      parsed.feature.length <= BACKLOG_NAME_SEGMENT_MAX_LENGTH &&
      parsed.page.length <= BACKLOG_NAME_SEGMENT_MAX_LENGTH
    ) {
      if (parsed.title.length < BACKLOG_RAW_TITLE_MIN_LENGTH) {
        throw new BacklogNameValidationError(
          `Title must be at least ${BACKLOG_RAW_TITLE_MIN_LENGTH} characters`,
        );
      }
      const composed = composeBacklogTitle(
        parsed.feature,
        parsed.page,
        parsed.title,
      );
      if (
        parsed.title.length > BACKLOG_RAW_TITLE_MAX_LENGTH ||
        composed.length > BACKLOG_FULL_TITLE_MAX_LENGTH
      ) {
        throw new BacklogNameValidationError(
          `Title must be at most ${BACKLOG_RAW_TITLE_MAX_LENGTH} characters`,
        );
      }
      return {
        feature: parsed.feature,
        page: parsed.page,
        title: composed,
      };
    }
    return {
      feature: null,
      page: null,
      title: trimmedTitle,
    };
  }

  return existing;
}

type FeaturePagePair = { feature: string | null; page: string | null };

export function mergeBacklogNameParts(
  pairs: FeaturePagePair[],
  selectedFeature?: string,
): { features: string[]; pages: string[] } {
  const featureMap = new Map<string, string>();
  const addFeature = (value: string | null) => {
    const trimmed = value?.trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (!featureMap.has(key)) {
      featureMap.set(key, trimmed);
    }
  };

  const selectedKey = selectedFeature?.trim().toLowerCase() || "";
  const preferredPageMap = new Map<string, string>();
  const otherPageMap = new Map<string, string>();

  const addPair = (pair: FeaturePagePair) => {
    addFeature(pair.feature);
    const pageTrimmed = pair.page?.trim();
    if (!pageTrimmed) return;
    const pageKey = pageTrimmed.toLowerCase();
    const featureKey = pair.feature?.trim().toLowerCase() || "";

    if (selectedKey && featureKey === selectedKey) {
      if (!preferredPageMap.has(pageKey)) {
        preferredPageMap.set(pageKey, pageTrimmed);
      }
      if (otherPageMap.has(pageKey)) {
        otherPageMap.delete(pageKey);
      }
    } else if (
      !preferredPageMap.has(pageKey) &&
      !otherPageMap.has(pageKey)
    ) {
      otherPageMap.set(pageKey, pageTrimmed);
    }
  };

  for (const pair of pairs) addPair(pair);

  const features = [...featureMap.values()].sort((a, b) => a.localeCompare(b));
  const pages = selectedKey
    ? [
        ...[...preferredPageMap.values()].sort((a, b) => a.localeCompare(b)),
        ...[...otherPageMap.values()].sort((a, b) => a.localeCompare(b)),
      ]
    : [...otherPageMap.values()].sort((a, b) => a.localeCompare(b));

  return { features, pages };
}
