import {Link} from '@chakra-ui/react';
import {Link as RouterLink} from 'react-router-dom';
import {SitarStringPage as Page} from 'sitar-string';
import 'sitar-string/styles.css';
import {useColorMode} from './components/chakra-ui/color-mode.tsx';
import {ColorModeButton} from './colorMode.tsx';
import {CONTROLS_ONLY} from './spiral/remote.ts';

// The page, its model and its engine are the sitar-string package's (github.com/meta-meta/sitar-string).
// This gives it the site's color mode, title and way home. The compiled models it fetches from
// public/dsp are copied from the package by `npm run sync:sitar-dsp`.
export default function SitarStringPage() {
  const theme = useColorMode().colorMode === 'light' ? 'light' : 'dark';
  return (
    <Page theme={theme} title="Sitar string · musicality.computer" controlsOnly={CONTROLS_ONLY}
      headerLinks={<Link asChild textDecoration="underline"><RouterLink to="/">Home</RouterLink></Link>}
      headerActions={<ColorModeButton/>}/>
  );
}
