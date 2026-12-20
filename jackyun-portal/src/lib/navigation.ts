export type NavigationGroupId = 'home' | 'learning' | 'practice' | 'time' | 'tools' | 'relax' | 'system';

export interface NavigationItem {
  id: string;
  labelKey: string;
  icon: string;
  href: string;
  group: NavigationGroupId;
  variantGroup?: 'music' | 'answerSheet';
  variant?: 'player' | 'sync' | 'standard';
  protected?: boolean;
  adminOnly?: boolean;
  betaOnly?: boolean;
  featureKey?: string;
}

export const NAVIGATION_GROUPS: Array<{ id: NavigationGroupId; label: string; icon: string }> = [
  { id: 'home', label: '首页', icon: 'home' },
  { id: 'learning', label: '学习', icon: 'school' },
  { id: 'practice', label: '刷题与考试', icon: 'quiz' },
  { id: 'time', label: '时间与日程', icon: 'schedule' },
  { id: 'tools', label: '工具与扩展', icon: 'extension' },
  { id: 'relax', label: '媒体与放松', icon: 'sports_esports' },
  { id: 'system', label: '系统', icon: 'settings' },
];

export const NAVIGATION_ITEMS: NavigationItem[] = [
  { id: 'dashboard', labelKey: 'nav.dashboard', icon: 'dashboard', href: '/dashboard', group: 'home', protected: true },
  { id: 'ai', labelKey: 'nav.ai', icon: 'auto_awesome', href: '/ai', group: 'home', protected: true },
  { id: 'schedule', labelKey: 'nav.schedule', icon: 'calendar_month', href: '/schedule', group: 'learning' },
  { id: 'practice-timer', labelKey: 'nav.practice-timer', icon: 'timer', href: '/practice-timer', group: 'learning' },
  { id: 'study-plan', labelKey: 'nav.study-plan', icon: 'school', href: '/study', group: 'learning' },
  { id: 'goal', labelKey: 'nav.goal', icon: 'flag', href: '/goal', group: 'learning' },
  { id: 'study-guide', labelKey: 'nav.study-guide', icon: 'auto_stories', href: '/study-guide', group: 'learning' },
  { id: 'ielts', labelKey: 'nav.ielts', icon: 'language', href: '/ielts', group: 'learning' },
  { id: 'ielts-writing', labelKey: 'nav.ielts-writing', icon: 'edit_note', href: '/ielts-writing', group: 'learning' },
  { id: 'reading', labelKey: 'nav.reading', icon: 'auto_stories', href: '/reading', group: 'learning', featureKey: 'reading' },
  { id: 'learning-resources', labelKey: 'nav.learning-resources', icon: 'travel_explore', href: '/resources', group: 'learning' },
  { id: 'vocab', labelKey: 'nav.vocab', icon: 'menu_book', href: '/vocab', group: 'learning' },
  { id: 'memory', labelKey: 'nav.memory', icon: 'psychology_alt', href: '/memory', group: 'learning' },
  { id: 'answer-sheet', labelKey: 'nav.answer-sheet', icon: 'content_paste', href: '/answer-sheet', group: 'practice', variantGroup: 'answerSheet', variant: 'standard' },
  { id: 'answer-sheet-sync', labelKey: 'nav.answer-sheet-sync', icon: 'sync', href: '/answer-sheet-sync', group: 'practice', variantGroup: 'answerSheet', variant: 'sync' },
  { id: 'mock', labelKey: 'nav.mock', icon: 'quiz', href: '/mock-portal', group: 'practice' },
  { id: 'quizwise', labelKey: 'nav.quizwise', icon: 'psychology', href: '/quiz', group: 'practice' },
  { id: 'review', labelKey: 'nav.review', icon: 'history_edu', href: '/review', group: 'practice', protected: true },
  { id: 'time-management', labelKey: 'nav.time-management', icon: 'timer', href: '/time-management', group: 'time' },
  { id: 'sleep', labelKey: 'nav.sleep', icon: 'bedtime', href: '/sleep', group: 'time' },
  { id: 'activity', labelKey: 'nav.activity', icon: 'insights', href: '/activity', group: 'time' },
  { id: 'tools', labelKey: 'nav.tools', icon: 'build', href: '/tools', group: 'tools' },
  { id: 'beta', labelKey: 'nav.beta', icon: 'science', href: '/beta', group: 'tools', protected: true, betaOnly: true },
  { id: 'studio', labelKey: 'nav.studio', icon: 'auto_awesome', href: '/studio', group: 'tools', protected: true },
  { id: 'userscripts', labelKey: 'nav.userscripts', icon: 'extension', href: '/userscripts', group: 'tools' },
  { id: 'plugins', labelKey: 'nav.plugins', icon: 'hub', href: '/plugins', group: 'tools' },
  { id: 'products', labelKey: 'nav.products', icon: 'devices', href: '/products', group: 'system' },
  { id: 'music-player', labelKey: 'nav.music-player', icon: 'music_note', href: '/music', group: 'relax', variantGroup: 'music', variant: 'player' },
  { id: 'music-sync', labelKey: 'nav.music-sync', icon: 'sync_alt', href: '/music-sync', group: 'relax', variantGroup: 'music', variant: 'sync' },
  { id: 'bilibili-sync', labelKey: 'nav.bilibili-sync', icon: 'smart_display', href: '/bilibili-sync', group: 'relax' },
  { id: 'relax', labelKey: 'nav.relax', icon: 'sports_esports', href: '/relax', group: 'relax' },
  { id: 'settings', labelKey: 'nav.settings', icon: 'settings', href: '/settings', group: 'system', protected: true },
  { id: 'update', labelKey: 'nav.update', icon: 'history', href: '/update', group: 'system' },
  { id: 'help-center', labelKey: 'nav.help-center', icon: 'help', href: '/help', group: 'system' },
  { id: 'admin', labelKey: 'nav.admin', icon: 'admin_panel_settings', href: '/admin', group: 'system', protected: true, adminOnly: true },
];

export function navigationIdFromPath(pathname: string): string | null {
  if (pathname === '/definitions' || pathname.startsWith('/definitions/') || pathname === '/poem' || pathname.startsWith('/poem/') || pathname === '/properties' || pathname.startsWith('/properties/')) return 'memory';
  return NAVIGATION_ITEMS.find((item) => pathname === item.href || pathname.startsWith(`${item.href}/`))?.id ?? null;
}
