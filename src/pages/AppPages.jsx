import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import Brand from "../components/Brand";

export { LandingPage } from "./Landing";
export { FeaturesPage, PricingPage, AboutPage, ContactPage } from "./PublicPages";
export { default as LoginPage } from "./AuthPage";
export { default as RegisterPage } from "./AuthPageRegister";
export { default as ForgotPasswordPage } from "./AuthPage";
export { default as SettingsPage } from "./SettingsPage";
export { default as InvitePage } from "./InvitePage";
export { OrganizationsPage, OrgMembersPage, OrgActivityPage, OrgSettingsPage } from "./OrgPages";
export { ProjectsPage, ProjectDetailPage } from "./dashboard/projects";
export { AgentsPage, AgentDetailsPage } from "./dashboard/agents";
export {
  DashboardHomePage, TasksPage, CopilotPage, AnalyticsPage, ReportsPage, ActivityPage, NotificationsPage,
  IntegrationsPage, UsagePage, SystemHealthPage, ProfilePage,
} from "./dashboard/pages";

export const NotFoundPage = () => (
  <div className="not-found">
    <div className="depth-rings" aria-hidden="true"><i /><i /><i /></div>
    <Brand />
    <span className="eyebrow">404 / Signal lost</span>
    <h1>That page drifted out of range.</h1>
    <Link className="btn btn-primary" to="/">Return home <ArrowRight size={15} /></Link>
  </div>
);
