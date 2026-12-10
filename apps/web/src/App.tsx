import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { AppProvider } from './context/AppContext';
import { CompareLabPage } from './pages/CompareLabPage';
import { CrossTrainingPage } from './pages/CrossTrainingPage';
import { CustomChartPage } from './pages/CustomChartPage';
import { DashboardPage } from './pages/DashboardPage';
import { ProfilePage } from './pages/ProfilePage';
import { WorkoutPreviewPage } from './pages/WorkoutPreviewPage';
import { WorldMapPage } from './pages/WorldMapPage';

export const App: React.FC = () => {
  return (
    <AppProvider>
      <BrowserRouter>
        <Layout>
          <Routes>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/workouts/:id" element={<WorkoutPreviewPage />} />
            <Route path="/map" element={<WorldMapPage />} />
            <Route path="/cross-training" element={<CrossTrainingPage />} />
            <Route path="/chart" element={<CustomChartPage />} />
            <Route path="/compare" element={<CompareLabPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Layout>
      </BrowserRouter>
    </AppProvider>
  );
};

export default App;
