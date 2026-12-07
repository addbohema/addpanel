import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

const root = createRoot(document.getElementById('root')!);
if (location.pathname === '/desktop-google-auth') {
  void import('./components/DesktopGoogleSignIn').then(({ DesktopGoogleSignIn }) => {
    root.render(<DesktopGoogleSignIn />);
  });
} else {
  root.render(<ErrorBoundary><App /></ErrorBoundary>);
}
