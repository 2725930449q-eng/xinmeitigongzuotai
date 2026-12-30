/* eslint-disable @lark-apaas/require-app-container -- 本地单机应用不经 lark 平台容器运行 */
import ErrorBoundary from './components/ErrorBoundary';
import React from 'react';
import { Route, Routes, Navigate } from 'react-router-dom';

import Layout from './components/Layout';
import NotFound from './pages/NotFound/NotFound';
import SettingsPage from './pages/settings';
import DashboardPage from './pages/dashboard';
import AiAssistantPage from './pages/ai-assistant';
import TopicsPage from './pages/topics';
import TopicDetailPage from './pages/topics/TopicDetailPage';
import ScriptRecordsPage from './pages/scripts/ScriptRecordsPage';
import ScriptEditorPage from './pages/scripts/ScriptEditorPage';
import PublishPage from './pages/publish';
import TaskQueuePage from './pages/publish/TaskQueuePage';
import LoginStatusPage from './pages/publish/LoginStatusPage';
import ReviewPage from './pages/review';
import ReviewAccountsPage from './pages/review/accounts';
import ReviewAccountDetailPage from './pages/review/accounts/AccountDetailPage';
import ReviewBenchmarksPage from './pages/review/benchmarks';
import ReviewBenchmarkDetailPage from './pages/review/benchmarks/BenchmarkDetailPage';
import AccountsPage from './pages/accounts';
import AccountDetailPage from './pages/accounts/AccountDetailPage';
import ClientsPage from './pages/clients';
import ClientDetailPage from './pages/clients/ClientDetailPage';
import PersonasPage from './pages/knowledge/personas';
import PersonaDetailPage from './pages/knowledge/personas/PersonaDetailPage';
import RadarPage from './pages/topics/radar';
import MethodologyPage from './pages/knowledge/methodology';
import LearningPage from './pages/knowledge/learning';
import ViralPage from './pages/knowledge/viral';
import ViralDetailPage from './pages/knowledge/viral/detail';

const RoutesComponent = () => {
  return (
    <ErrorBoundary>
      <Routes>
      <Route element={<Layout />}>
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="dashboard" element={<DashboardPage />} />
        <Route path="ai-assistant" element={<AiAssistantPage />} />
        <Route path="ai-assistant/:conversationId" element={<AiAssistantPage />} />
        <Route path="plans" element={<Navigate to="/accounts" replace />} />
        <Route path="planning" element={<Navigate to="/accounts" replace />} />
        <Route path="planning/*" element={<Navigate to="/accounts" replace />} />
        <Route path="topics" element={<TopicsPage />} />
        <Route path="topics/library" element={<TopicsPage />} />
        <Route path="topics/radar" element={<RadarPage />} />
        <Route path="topics/:id" element={<TopicDetailPage />} />
        <Route path="scripts" element={<Navigate to="/scripts/records" replace />} />
        <Route path="scripts/records" element={<ScriptRecordsPage />} />
        <Route path="scripts/records/:id" element={<ScriptEditorPage />} />
        <Route path="publish" element={<PublishPage />} />
        <Route path="publish/task-queue" element={<TaskQueuePage />} />
        <Route path="publish/login-status" element={<LoginStatusPage />} />
        <Route path="review" element={<ReviewPage />} />
        <Route path="review/accounts" element={<ReviewAccountsPage />} />
        <Route path="review/accounts/:id" element={<ReviewAccountDetailPage />} />
        <Route path="review/benchmarks" element={<ReviewBenchmarksPage />} />
        <Route path="review/benchmarks/:id" element={<ReviewBenchmarkDetailPage />} />
        <Route path="accounts" element={<AccountsPage />} />
        <Route path="accounts/:id" element={<AccountDetailPage />} />
        <Route path="clients" element={<ClientsPage />} />
        <Route path="clients/:id" element={<ClientDetailPage />} />
        <Route path="knowledge/methodology" element={<MethodologyPage />} />
        <Route path="knowledge/learning" element={<LearningPage />} />
        <Route path="knowledge/viral" element={<ViralPage />} />
        <Route path="knowledge/viral/:id" element={<ViralDetailPage />} />
        <Route path="knowledge/personas" element={<PersonasPage />} />
        <Route path="knowledge/personas/:id" element={<PersonaDetailPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="settings/ai" element={<Navigate to="/settings" replace />} />
        <Route path="settings/feishu" element={<Navigate to="/settings" replace />} />
        <Route path="settings/data-api" element={<Navigate to="/settings" replace />} />
      </Route>
      <Route path="*" element={<NotFound />} />
      </Routes>
    </ErrorBoundary>
  );
};

export default RoutesComponent;
