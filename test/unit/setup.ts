// jsdom lacks a few browser APIs that a drawer uses. These no-op stand-ins are what a
// testing-library suite needs, and what the README tells users to add.
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver;
