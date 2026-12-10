// Dashboard navigation, shared by the sidebar and the command palette.
import {
  Activity, BarChart3, Bell, Bot, Building2, CreditCard, FileText, FolderKanban, LayoutDashboard, ListTodo, Plug, Server, Settings, Sparkles, User, Users, History, SlidersHorizontal,
} from "lucide-react";

export const NAV = [
  ["Overview", "/dashboard", LayoutDashboard],
  ["Copilot", "/dashboard/copilot", Sparkles],
  ["Projects", "/dashboard/projects", FolderKanban],
  ["Tasks", "/dashboard/tasks", ListTodo],
  ["AI agents", "/dashboard/agents", Bot],
  ["Analytics", "/dashboard/analytics", BarChart3],
  ["Reports", "/dashboard/reports", FileText],
  ["Activity", "/dashboard/activity", Activity],
  ["Notifications", "/dashboard/notifications", Bell],
  ["Integrations", "/dashboard/integrations", Plug],
];
/** Shown only while an organization is the current workspace. */
export const TEAM = [
  ["Members", "/dashboard/org/members", Users],
  ["Team activity", "/dashboard/org/activity", History],
  ["Organization settings", "/dashboard/org/settings", SlidersHorizontal],
];
export const ORGANIZATIONS = ["Organizations", "/dashboard/organizations", Building2];
export const MANAGE = [
  ["AI usage", "/dashboard/usage", CreditCard],
  ["Settings", "/dashboard/settings", Settings],
];
export const ADMIN = [["System health", "/dashboard/system-health", Server]];
export const PROFILE = ["Profile", "/dashboard/profile", User];

/** Pages in sidebar order; Team pages only in an organization; System health only for admins; Profile last. */
export const palettePages = (isAdmin, isOrg = false) => [...NAV, ...(isOrg ? TEAM : []), ORGANIZATIONS, ...MANAGE, ...(isAdmin ? ADMIN : []), PROFILE];
