export interface NavigationItem {
  id: string;
  label: string;
  path: string;
  description?: string;
  enabled: boolean;
  badge?: string;
}

export interface NavigationGroup {
  id: string;
  label: string;
  items: NavigationItem[];
}
