export function eventLabel(key: string) {
  if (key === 'MARKETING_CAMPAIGN') return 'Announcements';
  return key.charAt(0) + key.slice(1).toLowerCase().replace(/_/g, ' ');
}
