const binary = new Map<string, (a: number, b: number) => number>([
  ["+", (a,b) => a + b], ["-", (a,b) => a - b], ["*", (a,b) => a * b],
  ["/", (a,b) => a / b], ["**", Math.pow], ["min", Math.min], ["max", Math.max],
]);
const unary = new Map<string, (x: number) => number>([
  ["neg", x => -x], ["abs", Math.abs], ["sqrt", Math.sqrt], ["exp", Math.exp],
  ["log", Math.log], ["log2", Math.log2], ["sin", Math.sin], ["cos", Math.cos],
  ["floor", Math.floor], ["ceil", Math.ceil],
]);

// Only the server's bounded arithmetic instructions run here. Formula text is display-only.
export function compute(program: (number|string)[], x: number, y: number, v = NaN, i = NaN) {
  const stack: number[] = [];
  for (const op of program) {
    if (typeof op === "number") stack.push(op);
    else if (op === "v" || op === "i") stack.push(op === "v" ? v : i);
    else if (op === "x" || op === "y") stack.push(op === "x" ? x : y);
    else {
      const right = stack.pop()!;
      const pair = binary.get(op);
      const value = pair ? pair(stack.pop()!, right) : unary.get(op)?.(right);
      if (value === undefined || !Number.isFinite(value) || Math.abs(value) > 1e15) return NaN;
      stack.push(value);
    }
  }
  return stack.length === 1 ? stack[0] : NaN;
}
