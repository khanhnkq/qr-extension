import { render } from 'preact';
import '../styles/tokens.css';
import App from './App';

const rootEl = document.getElementById('root');
if (rootEl) {
  render(<App />, rootEl);
}
