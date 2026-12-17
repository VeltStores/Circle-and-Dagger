// Details you can change without touching the rest of the page.
export const PRICE = 20000; // display only: the amount charged is set in lib/server.js
export const COUNTDOWN_TO = '2026-12-26T15:00:00+01:00'; // doors open
export const WHATSAPP = '2349084917483'; // support number with country code, digits only
export const EVENT_TIME = 'Doors 3pm, game 4pm';

export const DISTRICTS = [
  { name: 'The Docks', color: '#d2353d', text: 'Fog, cranes and cargo nobody signs for. Whatever came in last night is still here.' },
  { name: 'The Financial District', color: '#e0ad4c', text: 'Clean hands, dirty ledgers. Everyone here can explain where they were.' },
  { name: 'The Underbelly', color: '#86a86a', text: 'Below the streets, secrets are the only currency. Spend yours carefully.' },
  { name: 'The Heights', color: '#93b9d6', text: 'The best view in the city, and the furthest to fall.' },
  { name: 'Old Town', color: '#cf8150', text: 'Every family here has known the others for generations. That is the problem.' },
];

export const naira = (n) => `₦${n.toLocaleString('en-NG')}`;
