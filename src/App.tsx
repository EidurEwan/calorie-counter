import { useCallback, useEffect, useState } from 'react';
import type { Profile, Target } from './types';
import { getProfile, getTargets } from './lib/db';
import { Button } from './ui';
import { Setup } from './screens/Setup';
import { Today } from './screens/Today';

type State =
  | { status: 'loading' | 'failed' | 'setup' }
  | { status: 'ready'; profile: Profile; targets: Target[] };

export function App() {
  const [state, setState] = useState<State>({ status: 'loading' });

  const load = useCallback(async () => {
    try {
      const [profile, targets] = await Promise.all([getProfile(), getTargets()]);
      setState(profile && targets.length > 0 ? { status: 'ready', profile, targets } : { status: 'setup' });
    } catch (e) {
      console.error(e);
      setState({ status: 'failed' });
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  switch (state.status) {
    case 'loading':
      return <main className="page page-message" aria-busy="true"><p className="hint loading-note">Opening your log</p></main>;
    case 'failed':
      return (
        <main className="page page-message">
          <h1>Your log couldn’t be opened</h1>
          <p>
            It is stored on this phone, and the browser didn’t allow access to it. Private browsing or very low
            free space can cause this.
          </p>
          <Button variant="primary" onClick={() => { setState({ status: 'loading' }); void load(); }}>Try again</Button>
        </main>
      );
    case 'setup':
      return (
        <Setup
          onDone={async () => {
            // Asks the browser not to clear the log when space runs low. Refusal is harmless.
            navigator.storage?.persist?.().catch(() => undefined);
            await load();
          }}
        />
      );
    case 'ready':
      return <Today profile={state.profile} targets={state.targets} onChanged={load} />;
  }
}
