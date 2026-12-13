import { createRoot } from 'react-dom/client';
import App, { initializeProject } from './App';
import './styles.css';

const root = createRoot(document.getElementById('root')!);
void initializeProject().then(() => root.render(<App />));
