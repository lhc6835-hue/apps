// 사용자 셰이더도 화면에 바로 그릴 때(후처리 끔) 톤 매핑·색 공간 변환을 받게 해요.
// 후처리를 켜면(렌더 타깃에 그릴 때) three.js가 이 두 줄을 자동으로 빈 코드로 바꿔요.
export const screenFS = (src: string) =>
  src.replace(/}\s*$/, '\n  #include <tonemapping_fragment>\n  #include <colorspace_fragment>\n}\n');
