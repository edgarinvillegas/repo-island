// Takes the picture the shadows are read from: the city's depth as seen from
// the sun, drawn once a frame before the view itself. At street level it
// covers the streets around the player, for crisp edges; as the view rises it
// widens, up to the whole city.
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import type { LoadedWorld } from "../../game/store";
import { useGame } from "../../game/store";
import { live } from "../../player/live";
import { sharedUniforms } from "../shared";
import { CASTER_LAYER } from "./shadow";

const SIZE = 4096;
/** Widest area one picture may cover, as a radius in metres. */
const MAX_RADIUS = 900;
/** The area covered at street level. */
const NEAR_RADIUS = 250;

export function SunShadows({ world }: { world: LoadedWorld }) {
  const pass = useMemo(() => {
    const target = new THREE.WebGLRenderTarget(SIZE, SIZE, { depthBuffer: true });
    target.depthTexture = new THREE.DepthTexture(SIZE, SIZE);
    target.depthTexture.minFilter = THREE.NearestFilter;
    target.depthTexture.magFilter = THREE.NearestFilter;
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 10);
    camera.layers.set(CASTER_LAYER);
    // Back faces: a sunlit wall is never behind its own picture.
    const material = new THREE.MeshDepthMaterial({ side: THREE.BackSide });
    return { target, camera, material };
  }, []);

  useEffect(() => {
    sharedUniforms.uShadowMap.value = pass.target.depthTexture;
    return () => {
      sharedUniforms.uShadowTexel.value.z = 0;
      sharedUniforms.uShadowMap.value = null;
      pass.target.depthTexture?.dispose();
      pass.target.dispose();
      pass.material.dispose();
    };
  }, [pass]);

  const city = useMemo(() => {
    const b = world.layout.bounds;
    return { x: b.x + b.w / 2, z: b.z + b.d / 2, radius: Math.hypot(b.w, b.d) / 2 + world.layout.maxHeight * 0.5 + 40, height: world.layout.maxHeight };
  }, [world]);

  const scratch = useMemo(() => ({ centre: new THREE.Vector3(), bias: new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1) }), []);

  useFrame(({ gl, scene }) => {
    const { camera, target, material } = pass;
    const sun = sharedUniforms.uSunDir.value;
    // Indoors only the hall matters: a small picture, so its shadows are sharp.
    const indoors = useGame.getState().interior !== null;
    const wanted = indoors ? 45 : NEAR_RADIUS + Math.max(0, live.distance - 12) * 1.6;
    const whole = !indoors && wanted >= city.radius && city.radius <= MAX_RADIUS;
    const radius = whole ? city.radius : Math.min(MAX_RADIUS, wanted);
    const centre = scratch.centre.set(whole ? city.x : live.x, 0, whole ? city.z : live.z);
    const reach = radius + city.height + 200;

    // Aim along the sunlight, then slide the picture onto its own grid of
    // texels: without this the shadows' edges crawl as the player moves.
    camera.position.copy(centre).addScaledVector(sun, reach);
    camera.up.set(0, 1, 0);
    camera.lookAt(centre);
    camera.updateMatrixWorld();
    const texel = (2 * radius) / SIZE;
    const local = centre.clone().applyMatrix4(camera.matrixWorldInverse);
    const dx = local.x - Math.round(local.x / texel) * texel;
    const dy = local.y - Math.round(local.y / texel) * texel;
    camera.position.addScaledVector(new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0), -dx);
    camera.position.addScaledVector(new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1), -dy);
    camera.left = -radius;
    camera.right = radius;
    camera.top = radius;
    camera.bottom = -radius;
    camera.near = 1;
    camera.far = reach * 2;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();

    const before = { target: gl.getRenderTarget(), override: scene.overrideMaterial, background: scene.background };
    scene.overrideMaterial = material;
    scene.background = null;
    gl.setRenderTarget(target);
    gl.clear();
    gl.render(scene, camera);
    gl.setRenderTarget(before.target);
    scene.overrideMaterial = before.override;
    scene.background = before.background;

    sharedUniforms.uShadowMatrix.value.multiplyMatrices(scratch.bias, camera.projectionMatrix).multiply(camera.matrixWorldInverse);
    sharedUniforms.uShadowTexel.value.set(1 / SIZE, texel, 1);
  });
  return null;
}
