import { render } from 'preact';
import './ui/fonts.css';
import './ui/tokens.css';
import './ui/app.css';
import { App } from './ui/App';
import { init } from './ui/state';
import { setupPwa } from './ui/pwa';
import { initSync } from './ui/sync';
import { checkBiometric, setupAutoLock } from './ui/lock';

setupPwa();
setupAutoLock();
checkBiometric();
render(<App />, document.getElementById('app')!);
init().then(initSync);
