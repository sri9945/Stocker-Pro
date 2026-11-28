/**
 * Phase 0: Security Rules Adversarial Test Specification ("Dirty Dozen")
 * Verifies that all 12 adversarial payloads fail validation against StockerPro's Firestore rules.
 */

export interface AdversarialCase {
  id: number;
  name: string;
  path: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED';
  payload?: Record<string, unknown>;
}

export const DIRTY_DOZEN_CASES: AdversarialCase[] = [
  {
    id: 1,
    name: 'Shadow Ghost Field (isAdmin) Injection',
    path: '/users/userA',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { uid: 'userA', cashBalance: 500000, initialCapital: 500000, isAdmin: true },
  },
  {
    id: 2,
    name: 'Inflated Starting Cash Balance',
    path: '/users/userA',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { uid: 'userA', cashBalance: 9999999, initialCapital: 500000 },
  },
  {
    id: 3,
    name: 'Cross-User PII Read',
    path: '/users/userA',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'User Collection Directory Enumeration',
    path: '/users',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Unverified Email Write Attempt',
    path: '/users/userUnverified',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'ID Poisoning (Invalid Chars / Oversized ID)',
    path: '/users/userA/holdings/' + 'A'.repeat(150),
    operation: 'create',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Orphaned Holding Write Without Parent Account',
    path: '/users/ghostUser/holdings/RELIANCE_NS',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Identity Spoofing in Subcollection Document',
    path: '/users/userA/holdings/TCS_NS',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { userId: 'userB', symbol: 'TCS.NS' },
  },
  {
    id: 9,
    name: 'Terminal State Mutation on EXECUTED Order',
    path: '/users/userA/orders/ord1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { status: 'EXECUTED', price: 1 },
  },
  {
    id: 10,
    name: 'Watchlist Array Overflow (> 50 symbols)',
    path: '/users/userA/watchlists/wl1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { userId: 'userA', name: 'Spam', symbols: Array(55).fill('TCS.NS') },
  },
  {
    id: 11,
    name: 'Leaderboard PII Injection',
    path: '/leaderboard/userA',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { userId: 'userA', email: 'leak@example.com', isPublic: true },
  },
  {
    id: 12,
    name: 'Client Timestamp Forgery',
    path: '/users/userA/orders/ord2',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { createdAt: '2020-01-01T00:00:00Z' },
  },
];
