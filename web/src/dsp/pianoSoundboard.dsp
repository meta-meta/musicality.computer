declare name "Piano Soundboard";
import("stdfaust.lib");

// The physical piano's soundboard, after its voices are mixed: about one resonance every 13 Hz, as a real
// board has, dying in half a second low down and sooner above. At 100% it adds 11 dB below a click, and more to a held note near a resonance.
time = .55;
level = hslider("Soundboard",100,0,200,1)/100*.16 : si.smoo;
delay(i) = ba.take(i+1,(223,277,331,401,467,541,613,701));
sign(i) = 1-2*(i%2);
comb(i) = + ~ (@(delay(i)-1) : fi.lowpass(1,3800) : *(sign(i)*pow(10,-3*delay(i)/(ma.SR*time))));
diffuse(n) = fi.allpass_comb(1024,n,.55);
process = _ <: _, (fi.highpass(1,70) <: par(i,8,comb(i)*sign(int(i/2))) :> diffuse(113) : diffuse(337) : *(level)) :> _;
