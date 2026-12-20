import { tr } from '../i18n/language';
import { Component, type ReactNode } from 'react';

interface Props {
  name: string;
  children: ReactNode;
}

/** 某个区域出错时显示友好的提示，而不是整个页面白屏 */
export class ErrorBoundary extends Component<Props, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error(`[${this.props.name}]`, error);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="error-box">
          <div className="big-emoji">🛠️</div>
          <p>
            {tr('“{0}”区域出了点小问题：{1}', this.props.name, this.state.error.message)}
          </p>
          <button type="button" className="primary-btn" onClick={() => this.setState({ error: null })}>
            {tr('再试一次')}
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
