// Ready-made setups for a few kinds of business: the stages of the pipeline, the landing
// page, and the follow-up emails and texts. Pick one, then change any of it.
//
// A follow-up step runs on a trigger: when someone enters a stage ("enter", hours after),
// or before their booked call ("call", hours before). Words in {braces} are filled in.

const step = (trigger, hours, channel, subject, body) => ({ trigger, hours, channel, subject, body });

export const NICHES = {
  coaching: {
    label: 'Coaching',
    stages: [['enquiry', 'Enquiry', 'open'], ['call', 'Discovery call', 'booked'], ['offer', 'Programme offer', 'open'], ['won', 'Enrolled', 'won'], ['lost', 'Not now', 'lost']],
    page: { headline: 'Book a free intro call', subhead: 'Twenty minutes to talk about where you are, where you want to be, and whether coaching is the way to get there.', cta: 'Book my call' },
    steps: [
      step('enter:enquiry', 24, 'email', 'Still want to talk?', 'Hi {first_name},\n\nThanks for getting in touch with {business}. If you\'d still like a free intro call, you can pick a time here: {booking_link}\n\n{signature}'),
      step('enter:call', 0, 'email', 'Your call is booked', 'Hi {first_name},\n\nThanks for booking. Your call is {call_time}. Before then, think about one thing you\'d most like to change in the next three months.\n\n{signature}'),
      step('call', -24, 'text', '', 'Hi {first_name}, a reminder that your call with {business} is tomorrow, {call_time}. Reply STOP to stop texts.'),
      step('enter:offer', 0, 'email', 'Your programme, as we talked about', 'Hi {first_name},\n\nThanks for the call. As promised, here are the details of the programme we talked about. Reply with any questions.\n\n{signature}'),
      step('enter:offer', 96, 'text', '', 'Hi {first_name}, any questions about the programme? Happy to help. Reply STOP to stop texts.'),
    ],
  },
  agency: {
    label: 'Marketing agency',
    stages: [['lead', 'Lead', 'open'], ['call', 'Strategy call', 'booked'], ['proposal', 'Proposal', 'open'], ['won', 'Retainer signed', 'won'], ['lost', 'Lost', 'lost']],
    page: { headline: 'Get a free growth plan', subhead: 'Book a 30-minute strategy call. We\'ll look at your numbers and leave you with three things to try, whether or not we work together.', cta: 'Book my strategy call' },
    steps: [
      step('enter:lead', 24, 'email', 'Your free growth plan', 'Hi {first_name},\n\nThanks for your interest in {business}. Pick a time for your strategy call here: {booking_link}\n\n{signature}'),
      step('enter:call', 0, 'email', 'Your strategy call is booked', 'Hi {first_name},\n\nYou\'re booked for {call_time}. If you can, send over your last three months of ad and sales numbers before the call.\n\n{signature}'),
      step('call', -24, 'text', '', 'Hi {first_name}, a reminder that your strategy call with {business} is tomorrow, {call_time}. Reply STOP to stop texts.'),
      step('enter:proposal', 72, 'email', 'Here\'s the proposal we talked about', 'Hi {first_name},\n\nJust making sure the proposal reached you. Happy to walk through it on a quick call.\n\n{signature}'),
      step('enter:proposal', 168, 'text', '', 'Hi {first_name}, any questions on the proposal? Reply STOP to stop texts.'),
    ],
  },
  consulting: {
    label: 'Consulting',
    stages: [['enquiry', 'Enquiry', 'open'], ['call', 'Scoping call', 'booked'], ['sow', 'Statement of work', 'open'], ['won', 'Engaged', 'won'], ['lost', 'Not a fit', 'lost']],
    page: { headline: 'Talk through your project', subhead: 'Book a scoping call. You\'ll leave with a clear idea of what it would take, and what it would cost.', cta: 'Book a scoping call' },
    steps: [
      step('enter:enquiry', 24, 'email', 'Shall we find a time?', 'Hi {first_name},\n\nThanks for reaching out to {business}. You can book a scoping call here: {booking_link}\n\n{signature}'),
      step('enter:call', 0, 'email', 'Your scoping call is booked', 'Hi {first_name},\n\nYou\'re booked for {call_time}. A short note on what you\'re hoping to get done would help me prepare.\n\n{signature}'),
      step('call', -24, 'text', '', 'Hi {first_name}, a reminder that your call with {business} is tomorrow, {call_time}. Reply STOP to stop texts.'),
      step('enter:sow', 120, 'email', 'Any questions on the statement of work?', 'Hi {first_name},\n\nI wanted to check whether the statement of work answers your questions, and whether the dates still suit you.\n\n{signature}'),
    ],
  },
};

/** A fresh setup from a niche: stages, one landing page and the follow-up steps. */
export function setup(niche, newId) {
  const n = NICHES[niche] ?? NICHES.coaching;
  return {
    niche: NICHES[niche] ? niche : 'coaching',
    stages: n.stages.map(([id, name, kind]) => ({ id, name, kind })),
    pages: [{ id: newId('pg_'), slug: 'book', ...n.page, booking: true, on: true, views: 0, leads: 0 }],
    steps: n.steps.map((s) => ({ id: newId('st_'), on: true, ...s })),
  };
}
