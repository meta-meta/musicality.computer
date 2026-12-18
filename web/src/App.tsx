import './App.css'
import ColorMode from "./colorMode.tsx";
// import {MandelbrotMuse} from './MandelbrotMuse.tsx';
import {useTitle} from "./useTitle.tsx";
import {BrowserRouter, Route, Routes} from 'react-router-dom';
import {Home} from "./Home.tsx";
import {VR} from "./VR.tsx";
import {Theremin} from './Theremin.tsx';
import {Lumatone} from './Lumatone.tsx';
import {useMidiInitialization} from './useMidiInitialization.ts';
import {lazy, Suspense} from 'react';

const LumatoneXR = lazy(() => import('./LumatoneXR.tsx'));
const LumatonePractice = lazy(() => import('./LumatonePractice.tsx'));
const SpiralSpectrogramPage = lazy(() => import('./SpiralSpectrogramPage.tsx'));
const SpiralStereoPage = lazy(() => import('./SpiralStereoPage.tsx'));
const ThereminPerformancePage = lazy(() => import('./ThereminPerformancePage.tsx'));
const ThereminVoicePage = lazy(() => import('./ThereminVoicePage.tsx'));
const SitarStringPage = lazy(() => import('./SitarStringPage.tsx'));
const AcousticsPage = lazy(() => import('./AcousticsPage.tsx'));
const DialGallery = lazy(() => import('./DialGallery'));
const ThereminMenuPage = lazy(() => import('./ThereminMenuPage.tsx'));

function App() {

  useTitle('musicality.computer')
  useMidiInitialization();

  return (
    <>
      <BrowserRouter>
        <Routes>
          {/*<Route path="/mm?/*" element={null}/>*/}
          <Route path="/theremin/performance" element={null}/>
          <Route path="/theremin/voice" element={null}/>
          <Route path="/theremin/menu" element={null}/>
          <Route path="/sitar/string" element={null}/>
          <Route path="/acoustics" element={null}/>
          <Route path="/dials" element={null}/>
          <Route path="*" element={<ColorMode/>}/>
        </Routes>

        <Routes>
          <Route path="/" element={<Home/>}/>
          <Route path="/dials" element={<Suspense fallback="Loading dials…"><DialGallery/></Suspense>}/>
          <Route path="/vr" element={<VR/>}/>
          <Route path="/lumatone" element={<Lumatone/>}/>
          <Route path="/lumatone/xr" element={<Suspense fallback={<div>Loading 3D view…</div>}><LumatoneXR/></Suspense>}/>
          <Route path="/lumatone/practice" element={<Suspense fallback={<div>Loading practice…</div>}><LumatonePractice/></Suspense>}/>
          <Route path="/spiral" element={<Suspense fallback={<div>Loading spiral spectrogram…</div>}><SpiralSpectrogramPage/></Suspense>}/>
          <Route path="/spiral/stereo" element={<Suspense fallback={<div>Loading spiral spectrogram…</div>}><SpiralStereoPage/></Suspense>}/>
          <Route path="/theremin/menu" element={<Suspense fallback={<div>Loading menu…</div>}><ThereminMenuPage/></Suspense>}/>
          <Route path="/theremin/performance" element={<Suspense fallback={<div>Loading performance guide…</div>}><ThereminPerformancePage/></Suspense>}/>
          <Route path="/theremin/voice" element={<Suspense fallback={<div>Loading theremin voice…</div>}><ThereminVoicePage/></Suspense>}/>
          <Route path="/sitar/string" element={<Suspense fallback={<div>Loading sitar string…</div>}><SitarStringPage/></Suspense>}/>
          <Route path="/acoustics" element={<Suspense fallback={<div>Loading acoustics…</div>}><AcousticsPage/></Suspense>}/>
          <Route path="/theremin/*" element={<Theremin/>}/>
          {/*<Route path="/mm/:panX?/:panY?/:zoom?" element={<MandelbrotMuse/>}/>*/}
        </Routes>

      </BrowserRouter>
    </>
  )
}

export default App
