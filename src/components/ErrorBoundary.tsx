import React from 'react';

/** Shows a calm page instead of a white one when something breaks. The details stay in the browser's console. */
export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { broken: boolean }> {
  state = { broken: false };

  static getDerivedStateFromError() {
    return { broken: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('A page stopped working:', error, info.componentStack);
  }

  render() {
    if (!this.state.broken) return this.props.children;
    return (
      <div role="alert" className="min-h-screen p-6 flex flex-col items-center justify-center gap-4 text-center">
        <h1 className="text-2xl font-bold">حصلت مشكلة في الصفحة</h1>
        <p className="text-base">اللي سجّلته محفوظ. افتحها تاني وكمّل.</p>
        <button type="button" onClick={() => window.location.reload()} className="min-h-[48px] px-6 rounded-2xl bg-white text-slate-900 font-bold cursor-pointer">افتحها تاني</button>
      </div>
    );
  }
}
