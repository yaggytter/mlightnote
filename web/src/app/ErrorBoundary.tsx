import { Component, type ReactNode } from "react";

interface ErrorBoundaryProps {
  children: ReactNode;
}

/** Shows a way back instead of a blank page when a screen can't be drawn. */
export class ErrorBoundary extends Component<ErrorBoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="app-error">
        <h1>画面を表示できませんでした</h1>
        <p>保存した曲はこのブラウザに残っています。一覧に戻って、問題のある曲があれば削除してください。</p>
        <button type="button" className="button button--primary" onClick={() => window.location.reload()}>
          一覧に戻る
        </button>
      </div>
    );
  }
}
