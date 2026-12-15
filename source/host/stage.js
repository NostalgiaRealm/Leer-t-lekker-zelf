// Measured APWMainClass clients for all 541 releases (tools/validation/dimensions.py).
// Russian 2…52, 1, and the second pressing of 40 use a larger coordinate system.
export function stageSize(id) {
  const n=Number(id);
  const large=(n>=262 && n<=312) || n===381 || n===401;
  return large ? {width:1024,height:768} : {width:640,height:480};
}
