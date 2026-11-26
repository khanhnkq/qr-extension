import { render } from 'preact';
import '../styles/tokens.css';
import SnipApp from './SnipApp';

const rootEl = document.getElementById('root');
if (rootEl) {
  render(<SnipApp />, rootEl);
}
