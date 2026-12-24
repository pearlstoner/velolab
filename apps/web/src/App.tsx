import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { AppProvider } from './context/AppContext';
import { ActivitiesPage } from './pages/ActivitiesPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { CompareLabPage } from './pages/CompareLabPage';
import { CrossTrainingPage } from './pages/CrossTrainingPage';
import { CustomChartPage } from './pages/CustomChartPage';
import { HelpPage } from './pages/HelpPage';
import { ProfilePage } from './pages/ProfilePage';
import { TodayPage } from './pages/TodayPage';
import { WeightPage } from './pages/WeightPage';
import { WorkoutPreviewPage } from './pages/WorkoutPreviewPage';
import { WorldMapPage } from './pages/WorldMapPage';

export const App: React.FC = () => {
  return (
    <AppProvider>
      <BrowserRouter>
        <Layout>
          <Routes>
            <Route path="/" element={<TodayPage />} />
            <Route path="/activities" element={<ActivitiesPage />} />
            <Route path="/analytics" element={<AnalyticsPage />} />
            <Route path="/workouts/:id" element={<WorkoutPreviewPage />} />
            <Route path="/map" element={<WorldMapPage />} />
            <Route path="/cross-training" element={<CrossTrainingPage />} />
            <Route path="/chart" element={<CustomChartPage />} />
            <Route path="/compare" element={<CompareLabPage />} />
            <Route path="/weight" element={<WeightPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/help" element={<HelpPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Layout>
      </BrowserRouter>
    </AppProvider>
  );
};

export default App;
