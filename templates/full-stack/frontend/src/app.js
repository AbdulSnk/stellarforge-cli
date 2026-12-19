export const HEALTH_CONTRACT_VERSION = 1;

export const BACKEND_STATUS = Object.freeze({
  LOADING: 'loading',
  HEALTHY: 'healthy',
  UNAVAILABLE: 'unavailable',
});

export const STATUS_ELEMENT_ID = 'backend-status';
export const RETRY_BUTTON_ID = 'retry-backend';
export const DEFAULT_HEALTHCHECK_TIMEOUT_MS = 5000;

const STATUS_MESSAGES = Object.freeze({
  [BACKEND_STATUS.LOADING]: 'Status: checking backend...',
  [BACKEND_STATUS.HEALTHY]: 'Status: backend healthy',
  [BACKEND_STATUS.UNAVAILABLE]:
    'Status: backend unavailable. Use Retry backend status to try again.',
});

const RETRY_LABEL = 'Retry backend status';

export function createAppModel() {
  return {
    name: '{{projectName}}',
    network: 'Stellar Testnet',
    backendHealthPath: '/health',
  };
}

export function createStatusView(state, attempt = 0) {
  const message = STATUS_MESSAGES[state];
  if (message === undefined) {
    throw new Error(`Unknown backend status: ${state}`);
  }

  return Object.freeze({
    state,
    message,
    retryLabel: RETRY_LABEL,
    isLoading: state === BACKEND_STATUS.LOADING,
    attempt,
  });
}

export function createBackendStatusClient({
  fetchImpl = globalThis.fetch,
  healthPath = '/health',
  onStatusChange = () => {},
  timeoutMs = DEFAULT_HEALTHCHECK_TIMEOUT_MS,
} = {}) {
  let state = BACKEND_STATUS.LOADING;
  let attempt = 0;
  let inFlightPromise = null;

  const getState = () => createStatusView(state, attempt);

  const notify = () => {
    onStatusChange(getState());
  };

  const refresh = () => {
    if (inFlightPromise) {
      return inFlightPromise;
    }

    attempt += 1;
    state = BACKEND_STATUS.LOADING;
    notify();
    const currentAttempt = attempt;

    inFlightPromise = (async () => {
      let timeoutId;
      const controller =
        typeof AbortController === 'function' ? new AbortController() : null;
      try {
        if (typeof fetchImpl !== 'function') {
          throw new Error('fetch is unavailable');
        }

        const timeoutPromise = new Promise((_, reject) => {
          timeoutId = globalThis.setTimeout(() => {
            try {
              controller?.abort();
            } catch {
              // Ignore abort errors; timeout still wins.
            }
            reject(new Error('health check timed out'));
          }, timeoutMs);
        });

        const fetchPromise = (async () => {
          const response = await fetchImpl(healthPath, {
            headers: { accept: 'application/json' },
            ...(controller ? { signal: controller.signal } : {}),
          });
          if (!response.ok) {
            throw new Error('backend returned an error');
          }

          const payload = await response.json();
          const isSupportedHealthPayload =
            payload !== null &&
            typeof payload === 'object' &&
            !Array.isArray(payload) &&
            payload.status === 'ok' &&
            payload.version === HEALTH_CONTRACT_VERSION;

          if (!isSupportedHealthPayload) {
            throw new Error('backend returned an unsupported health response');
          }

          return BACKEND_STATUS.HEALTHY;
        })();

        const nextState = await Promise.race([fetchPromise, timeoutPromise]);
        if (currentAttempt === attempt) {
          state = nextState;
        }
      } catch {
        if (currentAttempt === attempt) {
          state = BACKEND_STATUS.UNAVAILABLE;
        }
      } finally {
        globalThis.clearTimeout(timeoutId);
        try {
          controller?.abort();
        } catch {
          // Ignore abort errors during cleanup.
        }
        if (currentAttempt === attempt) {
          inFlightPromise = null;
          notify();
        }
      }

      return getState();
    })();

    return inFlightPromise;
  };

  return Object.freeze({ getState, refresh });
}

export function renderBackendStatus(view, elements) {
  const { statusElement, retryButton } = elements;

  statusElement.textContent = view.message;
  statusElement.setAttribute('data-state', view.state);
  statusElement.setAttribute('aria-busy', String(view.isLoading));
  statusElement.className = `status status--${view.state}`;
  retryButton.disabled = view.isLoading;
  retryButton.textContent = view.retryLabel;

  return { statusElement, retryButton };
}

export function mountApp(document = globalThis.document, options = {}) {
  const statusElement = document.getElementById(STATUS_ELEMENT_ID);
  const retryButton = document.getElementById(RETRY_BUTTON_ID);

  if (!statusElement || !retryButton) {
    throw new Error(
      'Full Stack starter markup is missing the backend status elements.',
    );
  }

  const controller = createBackendStatusClient({
    ...options,
    onStatusChange: (view) => {
      renderBackendStatus(view, { statusElement, retryButton });
      options.onStatusChange?.(view);
    },
  });

  retryButton.addEventListener('click', () => {
    void controller.refresh();
  });

  renderBackendStatus(controller.getState(), { statusElement, retryButton });
  void controller.refresh();

  return controller;
}
