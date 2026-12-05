// ============================================================
//  gfx-light: patches to three.js's shared shader chunks (from the dropped v22.4 atmosphere build)
//  - soft sun shadows whose edges widen with distance from the caster (PCSS-style, replaces PCFSoft)
//  (v22.4's noise cloud shadows are gone: Skies casts shadows from the real clouds.)
//  Loaded before game.js so every lit material compiles with it.
// ============================================================
(() => {
  const C = THREE.ShaderChunk,
    L = THREE.ShaderLib;
  // shared by reference with every lit material (typed arrays are not copied by UniformsUtils.clone)
  // soft: softness (metres of penumbra per metre of caster height, 0 = plain PCF), max penumbra in texels, shadow box width (m), shadow depth range (m)
  const ATMOS = (window.ATMOS = { soft: new Float32Array([0.07, 14, 160, 1799]) });
  for (const k of ['lambert', 'phong', 'standard', 'physical', 'toon']) if (L[k]) L[k].uniforms.uSoftSh = { value: ATMOS.soft };

  let s = C.shadowmap_pars_fragment;
  const a = s.indexOf('#elif defined( SHADOWMAP_TYPE_PCF_SOFT )'),
    b = s.indexOf('#elif defined( SHADOWMAP_TYPE_VSM )');
  if (a > 0 && b > a) {
    s =
      s.slice(0, a) +
      `#elif defined( SHADOWMAP_TYPE_PCF_SOFT )
			// gfx-light (v22.4): blocker search, then a rotated Vogel-disc PCF whose radius grows with the caster-receiver gap
			vec2 texelSize = vec2( 1.0 ) / shadowMapSize;
			float wpt = uSoftSh.z / shadowMapSize.x;
			float ang = 6.2831853 * fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
			mat2 rot = mat2( cos( ang ), sin( ang ), - sin( ang ), cos( ang ) );
			float bsum = 0.0, bn = 0.0;
			for ( int i = 0; i < 8; i ++ ) {
				vec2 o = rot * atmVogel( i, 8.0 ) * uSoftSh.y * texelSize;
				float d = unpackRGBAToDepth( texture2D( shadowMap, shadowCoord.xy + o ) );
				if ( d < shadowCoord.z ) { bsum += d; bn += 1.0; }
			}
			if ( bn > 0.5 ) {
				float gap = max( shadowCoord.z - bsum / bn, 0.0 ) * uSoftSh.w;
				float pen = uSoftSh.x > 0.0 ? clamp( gap * uSoftSh.x / wpt, 1.1, uSoftSh.y ) : 1.1;
				float acc = 0.0;
				for ( int i = 0; i < 12; i ++ ) acc += texture2DCompare( shadowMap, shadowCoord.xy + rot * atmVogel( i, 12.0 ) * pen * texelSize, shadowCoord.z );
				shadow = acc / 12.0;
			}
		` +
      s.slice(b);
    s = s.replace(
      'float getShadow( sampler2D shadowMap,',
      `uniform vec4 uSoftSh;
	vec2 atmVogel( int i, float n ) { float fi = float( i ); float r = sqrt( ( fi + 0.5 ) / n ); float th = fi * 2.39996323; return vec2( cos( th ), sin( th ) ) * r; }
	float getShadow( sampler2D shadowMap,`
    );
    C.shadowmap_pars_fragment = s;
  } else console.warn('light: shadow chunk not patched');
})();
