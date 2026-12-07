import './styles/main.css';
import { WoodfishLabApp } from './ui/app';

const mount = document.getElementById('app');
if (mount) {
  new WoodfishLabApp(mount);
}
