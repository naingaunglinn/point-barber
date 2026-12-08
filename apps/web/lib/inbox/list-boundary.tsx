'use client';

import { Component, type ReactNode } from 'react';

import { Button } from '@point/ui';

// A tab list that throws while rendering must not take the whole approvals screen down (AD-STATE-03 ·
// add-notifications-inbox design D12): the shell shows `inbox.loadError` with Retry in its place.

interface Props {
  readonly message: string;
  readonly retryLabel: string;
  readonly children: ReactNode;
}

export class InboxListBoundary extends Component<Props, { readonly failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <div
        role="alert"
        className="flex flex-col items-center gap-3 rounded-lg border border-border px-4 py-8 text-center"
        data-testid="inbox-error"
      >
        <p>{this.props.message}</p>
        <Button variant="secondary" onClick={() => this.setState({ failed: false })}>
          {this.props.retryLabel}
        </Button>
      </div>
    );
  }
}
