import { Component, type ReactNode } from 'react';

interface Props {
  /** When this changes after an error, the children are tried again. */
  resetKey: string;
  onError(message: string): void;
  children: ReactNode;
}

/** Keeps a crash inside `children` from blanking the whole window: reports it and renders nothing instead. */
export class ErrorBoundary extends Component<Props, { failedKey: string | null }> {
  override state = { failedKey: null as string | null };

  static getDerivedStateFromError() {
    return { failedKey: '' };
  }

  override componentDidCatch(error: unknown) {
    this.setState({ failedKey: this.props.resetKey });
    this.props.onError(error instanceof Error ? error.message : String(error));
  }

  override render() {
    const { failedKey } = this.state;
    if (failedKey !== null && (failedKey === '' || failedKey === this.props.resetKey)) return null;
    return this.props.children;
  }
}
