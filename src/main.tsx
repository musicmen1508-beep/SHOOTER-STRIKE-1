import { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';

const isArmPreview =
  typeof window !== 'undefined' &&
  (new URLSearchParams(window.location.search).get('preview') === 'arm' ||
    window.location.hash === '#arm-preview');

const App = lazy(() => import('./App.tsx'));
const LeftArmPreviewStudio = lazy(() => import('./components/LeftArmPreviewStudio.tsx'));

createRoot(document.getElementById('root')!).render(
  <Suspense fallback={<div className="h-[100dvh] w-full bg-[#0d1016]" />}>
    {isArmPreview ? <LeftArmPreviewStudio /> : <App />}
  </Suspense>
);
