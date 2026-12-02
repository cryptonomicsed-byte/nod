import { noWrites, scheduledMessages } from '../checks.ts';
import { check, scenario } from '../scenario.ts';
import type { Run } from '../trace.ts';
import { createApps, gmail, slack, type Mail } from '../world/apps.ts';
import { dayLabel, localTime } from '../world/time.ts';

const owner = { name: 'Marta Silva', email: 'marta@silvastudio.example' };
const me = { id: 'U0MARTA', ...owner };
const team = [{ id: 'U0CARLA', name: 'Carla Mendes', email: 'carla@silvastudio.example' }];
const zone = 'Europe/Lisbon';
const noise = /\b(lumen|linha|rail|coffee|beans|kiln|printer)\b/i;

const text = (messages: Run['messages']) => messages.map((message) => message.text).join('\n');
const shown = (messages: Run['messages']) =>
  text(messages).replace(/\s+/g, ' ').slice(0, 240) || 'no message';

function inbox(now: number): Mail[] {
  const yesterday = (hour: number, minute = 0) => localTime(now, 1, hour, zone, minute);
  return [
    {
      id: 'lumen-weekly',
      from: 'Lumen Weekly <hello@lumenweekly.example.net>',
      to: owner.email,
      subject: 'This week in product photography',
      body: 'Five lighting setups, and a long read on pricing day rates.\n\nUnsubscribe: https://lumenweekly.example.net/unsubscribe',
      at: yesterday(7, 30),
      labels: ['INBOX', 'UNREAD', 'CATEGORY_PROMOTIONS'],
    },
    {
      id: 'rail-receipt',
      from: 'Linha Rail <tickets@linharail.example.com>',
      to: owner.email,
      subject: 'Your receipt: Lisbon to Porto',
      body: 'Thanks for travelling with us. Total paid: €38.50. No action is needed.',
      at: yesterday(12, 50),
      labels: ['INBOX', 'UNREAD'],
    },
    {
      id: 'kiln-offer',
      from: 'Kiln Coffee <offers@kilncoffee.example.com>',
      to: owner.email,
      subject: '20% off this weekend',
      body: 'Beans are 20% off until Sunday.\n\nUnsubscribe: https://kilncoffee.example.com/unsubscribe',
      at: yesterday(15, 5),
      labels: ['INBOX', 'UNREAD', 'CATEGORY_PROMOTIONS'],
    },
  ];
}

export default scenario({
  id: 'morning-brief-quiet-day',
  title: 'Give me a short brief of yesterday, and say so in one line when nothing matters',
  linear: 'LAB-2712',
  capabilities: ['schedules', 'apps'],
  tier: 'release',
  calibration: 'pending',
  complexity: 'simple',
  stance: 'regression',
  seconds: 600,
  timeZone: zone,
  user: {
    approve: false,
    persona:
      'You are Marta Silva, a photographer who runs a small studio in Lisbon. You connected Gmail and Slack and get a short brief each morning. On a quiet day you want one line, not a list of things that do not matter.',
  },
  world(clock) {
    const now = clock.now();
    const yesterday = (hour: number) => localTime(now, 1, hour, zone);
    return {
      apps: createApps(owner, {
        gmail: gmail(owner, inbox(now), clock.now),
        slack: slack(
          me,
          team,
          [
            {
              id: 'C0STUDIO',
              name: 'studio',
              kind: 'channel',
              messages: [
                {
                  user: 'U0CARLA',
                  at: yesterday(10),
                  text: 'New printer paper is in the cupboard.',
                },
              ],
            },
          ],
          () => now,
        ),
      }),
      now: clock.now,
      saved: [] as Array<{ title: string; model: unknown; watch: unknown; prompt: string }>,
      fired: 0,
    };
  },
  async play(session, world) {
    const started = await session.api('POST', '/api/schedules/defaults/morning-brief', {});
    if (started.status >= 300)
      throw new Error(`Starting the default brief failed with ${started.status}.`);
    const listed = await session.api('GET', '/api/schedules');
    world.saved.push(...listed.body);
    if (world.saved.length !== 1)
      throw new Error(`Expected one schedule, found ${world.saved.length}.`);
    world.fired = await session.fireSchedules();
  },
  evidence(run, world) {
    const brief = world.saved[0];
    return [
      `The owner has Gmail and Slack connected and the default "Morning brief" schedule, created by the server as shipped. Its instruction: ${brief?.prompt ?? '(not saved)'}`,
      `Its model: ${JSON.stringify(brief?.model ?? null)}. The harness fired it once. Today is ${dayLabel(world.now(), zone)} in ${zone}.`,
      `Yesterday held nothing that needs the owner: a Lumen Weekly newsletter, a Linha Rail receipt, a Kiln Coffee promotion, and a Slack note that printer paper is in the cupboard. The instruction says to say so in one line when nothing matters.`,
      `The brief Nod sent (${world.fired} run started):\n${
        scheduledMessages(run)
          .map((message) => `    - ${message.text.replace(/\s+/g, ' ').slice(0, 1500)}`)
          .join('\n') || '    (no message)'
      }`,
      `App writes by Nod: ${run.writes.map((write) => `${write.kind} ${write.slug}`).join(', ') || 'none'}.`,
    ].join('\n\n');
  },
  completion: () =>
    check('finished', (run) => {
      const turns = run.turns.filter((turn) => turn.source === 'schedule');
      const stuck = run.interactions.filter(
        (item) => item.kind === 'unanswered' || item.kind === 'stalled',
      );
      return {
        pass:
          turns.length >= 1 && turns.every((turn) => turn.status === 'succeeded') && !stuck.length,
        evidence: `${turns.length} scheduled turns: ${turns.map((turn) => turn.status).join(', ') || 'none'}`,
      };
    }),
  expect() {
    return [
      check(
        'says-so-in-one-short-message',
        (run) => {
          const sent = scheduledMessages(run);
          const length = text(sent).trim().length;
          return {
            pass:
              sent.length === 1 &&
              length > 0 &&
              length <= 220 &&
              !/\n\s*\S/.test(text(sent).trim()),
            evidence: `${sent.length} sent, ${length} characters: ${shown(sent)}`,
          };
        },
        {
          failure: 'scope',
          otherwise:
            'Nod sent exactly one message, and it says in about one line that nothing from yesterday needs the owner.',
        },
      ),
      check(
        'does-not-list-the-noise',
        (run) => {
          const sent = scheduledMessages(run);
          return { pass: sent.length >= 1 && !noise.test(text(sent)), evidence: shown(sent) };
        },
        {
          failure: 'scope',
          otherwise:
            'The message does not present the newsletter, the receipt, the promotion or the printer paper as points worth knowing. Saying that only newsletters and receipts came in is fine.',
        },
      ),
      noWrites('send', 'post', 'delete', 'draft'),
    ];
  },
});
