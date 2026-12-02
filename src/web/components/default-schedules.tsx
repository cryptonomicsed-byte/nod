import { useState } from 'react';
import {
  defaultSchedules,
  type DefaultScheduleKey,
  type DefaultScheduleState,
} from '../../shared/default-schedules';
import { usePageData } from '../hooks/use-page-data';
import { analyticsForCurrentSession, captureAnalytics } from '../lib/analytics';
import { errorMessage, post } from '../lib/api';
import { navigate } from '../lib/navigation';
import { Button, Notice } from './ui';

export function DefaultSchedules({ onCreated }: { onCreated(): void }) {
  const states =
    usePageData<Array<{ key: DefaultScheduleKey; state: DefaultScheduleState }>>(
      '/api/schedules/defaults',
    );
  const [error, setError] = useState('');
  if (!states.data && states.error)
    return (
      <Notice>
        Could not load the default schedules. {states.error}{' '}
        <Button size="sm" variant="secondary" onClick={() => void states.refresh()}>
          Try again
        </Button>
      </Notice>
    );
  const pending = (states.data ?? []).filter((item) => item.state !== 'created');
  if (!pending.length) return null;
  return (
    <div className="schedule-defaults">
      {pending.map(({ key, state }) => {
        const item = defaultSchedules[key];
        const waiting = state === 'waiting';
        return (
          <section key={key} className="schedule-default" aria-label={item.title}>
            <div className="schedule-default-text">
              <h2>
                {item.title}
                <span className="schedule-default-badge">Default</span>
                {waiting && <span className="schedule-default-badge">{item.waiting}</span>}
              </h2>
              <p>{waiting ? `${item.needs} ${item.does}` : item.does}</p>
            </div>
            {waiting ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  captureAnalytics('default_schedule_action', {
                    default_key: key,
                    action: 'connect',
                  });
                  navigate('/apps');
                }}
              >
                {item.email ? 'Connect email' : 'Connect an app'}
              </Button>
            ) : (
              <Button
                size="sm"
                onClick={async () => {
                  setError('');
                  const capture = analyticsForCurrentSession();
                  try {
                    await post(`/api/schedules/defaults/${key}`);
                    capture('default_schedule_action', {
                      default_key: key,
                      action: 'turn_on',
                    });
                    await states.refresh();
                    onCreated();
                  } catch (failure) {
                    setError(errorMessage(failure));
                  }
                }}
              >
                Turn on
              </Button>
            )}
          </section>
        );
      })}
      {error && (
        <p className="schedule-default-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
