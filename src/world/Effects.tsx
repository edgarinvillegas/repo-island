// Post-processing: bloom makes the neon glow, then tone mapping and a vignette.
import { Bloom, EffectComposer, SMAA, TiltShift2, ToneMapping, Vignette } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";

export function Effects({ day = false, miniature = false }: { day?: boolean; miniature?: boolean }) {
  // A miniature: sharp across the middle of the view, blurred above and below.
  if (day && miniature) {
    return (
      <EffectComposer multisampling={0}>
        <Bloom mipmapBlur intensity={0.45} luminanceThreshold={1.5} luminanceSmoothing={0.4} radius={0.75} />
        <TiltShift2 blur={0.22} taper={0.55} start={[0, 0.5]} end={[1, 0.5]} samples={12} />
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        <SMAA />
        <Vignette offset={0.3} darkness={0.4} />
      </EffectComposer>
    );
  }
  // Daylight: only the sun, glints and lamps are bright enough to glow.
  if (day) {
    return (
      <EffectComposer multisampling={0}>
        <Bloom mipmapBlur intensity={0.45} luminanceThreshold={1.5} luminanceSmoothing={0.4} radius={0.75} />
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        <SMAA />
        <Vignette offset={0.3} darkness={0.4} />
      </EffectComposer>
    );
  }
  // Multisampling is off on purpose: with HDR bloom it produced blown-out
  // patches at polygon edges. SMAA smooths the edges instead.
  return (
    <EffectComposer multisampling={0}>
      <Bloom mipmapBlur intensity={0.9} luminanceThreshold={0.55} luminanceSmoothing={0.3} radius={0.7} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <SMAA />
      <Vignette offset={0.25} darkness={0.7} />
    </EffectComposer>
  );
}
