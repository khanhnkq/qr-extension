import { render } from 'preact';
import '../styles/tokens.css';
import StudioApp from './StudioApp';

const rootEl = document.getElementById('root');
if (rootEl) {
  render(<StudioApp />, rootEl);
}
