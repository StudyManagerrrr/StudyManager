// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nProvider } from './i18n';
import { NotificationProvider, useNotifications } from './notifications';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
});
beforeEach(() => { localStorage.setItem('guardian_language', 'en'); });

function NotificationProbe() {
  const { notify, confirm, clearAll } = useNotifications();
  return <>
    <button onClick={() => { notify('success', 'Changes saved.'); notify('success', 'Changes saved.'); }}>save</button>
    <button onClick={() => notify('error', 'Something failed.')}>error</button>
    <button onClick={() => notify('warning', 'Check your input.')}>warning</button>
    <button onClick={() => {
      notify('info', 'Toast 1');
      notify('info', 'Toast 2');
      notify('info', 'Toast 3');
      notify('info', 'Toast 4');
      notify('info', 'Toast 5');
    }}>burst</button>
    <button onClick={() => clearAll()}>clear-all</button>
    <button onClick={async () => { const accepted = await confirm('Submit this quiz?', 'Submit quiz'); document.body.dataset.confirmed = String(accepted); }}>confirm</button>
  </>;
}

describe('shared feedback system', () => {
  it('shows a deduplicated accessible toast and lets the user dismiss it', () => {
    render(<I18nProvider><NotificationProvider><NotificationProbe /></NotificationProvider></I18nProvider>);
    fireEvent.click(screen.getByText('save'));
    expect(screen.getAllByRole('status').filter(item => item.textContent?.includes('Changes saved.'))).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
    expect(screen.queryByText('Changes saved.')).toBeNull();
  });

  it('waits for an accessible confirmation choice', async () => {
    render(<I18nProvider><NotificationProvider><NotificationProbe /></NotificationProvider></I18nProvider>);
    fireEvent.click(screen.getByText('confirm'));
    expect(screen.getByRole('alertdialog').textContent).toContain('Submit this quiz?');
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(document.body.dataset.confirmed).toBe('true'));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('auto-dismisses toasts after timeout and resets timer on duplicate re-trigger', () => {
    vi.useFakeTimers();
    render(<I18nProvider><NotificationProvider><NotificationProbe /></NotificationProvider></I18nProvider>);

    fireEvent.click(screen.getByText('save'));
    fireEvent.click(screen.getByText('error'));
    fireEvent.click(screen.getByText('warning'));

    expect(screen.getByText('Changes saved.')).toBeTruthy();
    expect(screen.getByText('Something failed.')).toBeTruthy();
    expect(screen.getByText('Check your input.')).toBeTruthy();

    // Advance 3000ms and re-trigger duplicate 'Changes saved.' to reset its 4500ms timer
    act(() => { vi.advanceTimersByTime(3000); });
    fireEvent.click(screen.getByText('save'));

    // At 4500ms total, 'Changes saved.' should still be visible because its timer was reset at 3000ms
    act(() => { vi.advanceTimersByTime(1500); });
    expect(screen.getByText('Changes saved.')).toBeTruthy();
    expect(screen.getByText('Something failed.')).toBeTruthy();
    expect(screen.getByText('Check your input.')).toBeTruthy();

    // At 6000ms total, error and warning auto-dismiss while re-triggered success remains until 7500ms
    act(() => { vi.advanceTimersByTime(1500); });
    expect(screen.queryByText('Something failed.')).toBeNull();
    expect(screen.queryByText('Check your input.')).toBeNull();
    expect(screen.getByText('Changes saved.')).toBeTruthy();

    // At 7500ms total, re-triggered success auto-dismisses
    act(() => { vi.advanceTimersByTime(1500); });
    expect(screen.queryByText('Changes saved.')).toBeNull();
  });

  it('limits visible toasts to 4 and evicts the oldest with timer cleanup', () => {
    vi.useFakeTimers();
    const clearTimeoutSpy = vi.spyOn(window, 'clearTimeout');
    render(<I18nProvider><NotificationProvider><NotificationProbe /></NotificationProvider></I18nProvider>);

    fireEvent.click(screen.getByText('burst'));

    expect(screen.queryByText('Toast 1')).toBeNull();
    expect(screen.getByText('Toast 2')).toBeTruthy();
    expect(screen.getByText('Toast 3')).toBeTruthy();
    expect(screen.getByText('Toast 4')).toBeTruthy();
    expect(screen.getByText('Toast 5')).toBeTruthy();
    expect(screen.getAllByRole('status')).toHaveLength(4);
    expect(clearTimeoutSpy).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(4);
  });

  it('clears all active toasts and timers via clearAll()', () => {
    vi.useFakeTimers();
    const clearTimeoutSpy = vi.spyOn(window, 'clearTimeout');
    render(<I18nProvider><NotificationProvider><NotificationProbe /></NotificationProvider></I18nProvider>);

    fireEvent.click(screen.getByText('save'));
    fireEvent.click(screen.getByText('error'));
    expect(screen.getByText('Changes saved.')).toBeTruthy();
    expect(screen.getByText('Something failed.')).toBeTruthy();

    const callsBeforeClear = clearTimeoutSpy.mock.calls.length;
    fireEvent.click(screen.getByText('clear-all'));

    expect(screen.queryByText('Changes saved.')).toBeNull();
    expect(screen.queryByText('Something failed.')).toBeNull();
    expect(clearTimeoutSpy.mock.calls.length - callsBeforeClear).toBe(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cleans up active timers on unmount', () => {
    vi.useFakeTimers();
    const clearTimeoutSpy = vi.spyOn(window, 'clearTimeout');
    const { unmount } = render(<I18nProvider><NotificationProvider><NotificationProbe /></NotificationProvider></I18nProvider>);

    fireEvent.click(screen.getByText('save'));
    fireEvent.click(screen.getByText('error'));
    expect(vi.getTimerCount()).toBe(2);

    const callsBeforeUnmount = clearTimeoutSpy.mock.calls.length;
    unmount();

    expect(clearTimeoutSpy.mock.calls.length - callsBeforeUnmount).toBe(2);
    expect(vi.getTimerCount()).toBe(0);
  });
});
