'use client';

import { useEffect, useState } from 'react';
import { BellRing } from 'lucide-react';
import { useToast } from '@/components/toast';

type State = 'checking' | 'unsupported' | 'ios-install' | 'blocked' | 'off' | 'on' | 'busy';

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** Push alerts for this device (E158): on, off, or why they cannot be turned on here. */
export function PushToggle({ publicKey }: { publicKey: string }) {
  const { show } = useToast();
  const [state, setState] = useState<State>('checking');

  // The device's push state lives only in the browser, so it can only be read after mount.
  useEffect(() => {
    (async () => {
      const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
      const ios = /iPad|iPhone|iPod/.test(navigator.userAgent);
      const standalone = window.matchMedia('(display-mode: standalone)').matches;
      if (!supported) return setState(ios && !standalone ? 'ios-install' : 'unsupported');
      if (Notification.permission === 'denied') return setState('blocked');
      const reg = await navigator.serviceWorker.getRegistration('/');
      const sub = await reg?.pushManager.getSubscription();
      setState(sub ? 'on' : 'off');
    })().catch(() => setState('unsupported'));
  }, []);

  async function turnOn() {
    setState('busy');
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') return setState(permission === 'denied' ? 'blocked' : 'off');
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) }));
      const res = await fetch('/api/push', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sub.toJSON()) });
      if (!res.ok) throw new Error('save failed');
      setState('on');
      show('Alerts are on for this device.', 'success');
    } catch {
      setState('off');
      show('Could not turn alerts on for this device.', 'error');
    }
  }

  async function turnOff() {
    setState('busy');
    try {
      const reg = await navigator.serviceWorker.getRegistration('/');
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await fetch('/api/push', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) });
        await sub.unsubscribe();
      }
      setState('off');
      show('Alerts are off for this device.', 'success');
    } catch {
      setState('on');
      show('Could not turn alerts off.', 'error');
    }
  }

  async function test() {
    const res = await fetch('/api/push/test', { method: 'POST' }).catch(() => null);
    const sent = res?.ok ? ((await res.json()) as { sent: number }).sent : 0;
    show(sent ? 'Test alert sent.' : 'No alert could be sent to your devices.', sent ? 'success' : 'error');
  }

  const note: Partial<Record<State, string>> = {
    unsupported: 'This browser cannot receive push alerts.',
    'ios-install': 'On iPhone and iPad, add erena to your Home Screen first (Share → Add to Home Screen), then open it from there and turn alerts on.',
    blocked: 'Notifications are blocked for erena in this browser. Allow them in the browser’s site settings, then come back.',
  };
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
      <span className="flex min-w-0 flex-1 items-start gap-2">
        <BellRing className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
        <span>
          <span className="font-medium">This device</span>
          <span className="block text-muted-foreground">{note[state] ?? (state === 'on' ? 'Alerts are on here.' : state === 'checking' ? 'Checking…' : 'Alerts are off here.')}</span>
        </span>
      </span>
      <span className="flex gap-2">
        {state === 'on' && <button type="button" className="btn" onClick={test}>Send a test</button>}
        {(state === 'off' || state === 'busy') && <button type="button" className="btn btn-primary" disabled={state === 'busy'} onClick={turnOn}>Turn on</button>}
        {state === 'on' && <button type="button" className="btn" onClick={turnOff}>Turn off</button>}
      </span>
    </div>
  );
}
