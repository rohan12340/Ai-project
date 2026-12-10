import { lazy, Suspense } from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import DynamicEnhancer, { GlowOrbs } from "./components/DynamicEnhancer";
import PublicLayout from "./layouts/PublicLayout";
import DashboardLayout from "./layouts/DashboardLayout";
import RouteStage from "./components/RouteStage";

const UpdatePrompt = lazy(() => import("./components/UpdatePrompt"));
import {
  LandingPage, FeaturesPage, PricingPage, AboutPage, ContactPage, LoginPage, RegisterPage, ForgotPasswordPage,
  DashboardHomePage, AgentsPage, AgentDetailsPage, ProjectsPage, ProjectDetailPage, TasksPage, CopilotPage,
  AnalyticsPage, ReportsPage, ActivityPage, NotificationsPage, IntegrationsPage, ProfilePage, SettingsPage,
  UsagePage, SystemHealthPage, NotFoundPage, InvitePage, OrganizationsPage, OrgMembersPage, OrgActivityPage, OrgSettingsPage,
} from "./pages/AppPages";

function App() {
  return (
    <BrowserRouter>
      <GlowOrbs />
      <DynamicEnhancer />
      <Suspense fallback={null}><UpdatePrompt /></Suspense>
      <Routes>
        <Route element={<PublicLayout />}>
          <Route path="/" element={<LandingPage />} />
          <Route path="/features" element={<FeaturesPage />} />
          <Route path="/pricing" element={<PricingPage />} />
          <Route path="/about" element={<AboutPage />} />
          <Route path="/contact" element={<ContactPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/invite/:token" element={<InvitePage />} />
        </Route>

        <Route path="/dashboard" element={<DashboardLayout />}>
          <Route index element={<DashboardHomePage />} />
          <Route path="copilot" element={<CopilotPage />} />
          <Route path="agents" element={<AgentsPage />} />
          <Route path="agents/:id" element={<AgentDetailsPage />} />
          <Route path="projects" element={<ProjectsPage />} />
          <Route path="projects/:id" element={<ProjectDetailPage />} />
          <Route path="tasks" element={<TasksPage />} />
          <Route path="analytics" element={<AnalyticsPage />} />
          <Route path="reports" element={<ReportsPage />} />
          <Route path="activity" element={<ActivityPage />} />
          <Route path="notifications" element={<NotificationsPage />} />
          <Route path="integrations" element={<IntegrationsPage />} />
          <Route path="profile" element={<ProfilePage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="usage" element={<UsagePage />} />
          <Route path="system-health" element={<SystemHealthPage />} />
          <Route path="organizations" element={<OrganizationsPage />} />
          <Route path="org/members" element={<OrgMembersPage />} />
          <Route path="org/activity" element={<OrgActivityPage />} />
          <Route path="org/settings" element={<OrgSettingsPage />} />
          {/* Team lives under org/members; billing replaced by usage */}
          <Route path="team" element={<Navigate to="/dashboard/org/members" replace />} />
          <Route path="billing" element={<Navigate to="/dashboard/usage" replace />} />
        </Route>

        <Route path="*" element={<RouteStage><NotFoundPage /></RouteStage>} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
