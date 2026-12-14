"""Compile a small arithmetic language to data for the browser's math renderer."""
import ast
import math
import operator

from pydantic import BaseModel, Field, model_validator

BINARY = {ast.Add: "+", ast.Sub: "-", ast.Mult: "*", ast.Div: "/", ast.Pow: "**"}
FUNCTIONS = {
    "+": operator.add, "-": operator.sub, "*": operator.mul, "/": operator.truediv,
    "**": math.pow, "neg": operator.neg, "abs": abs, "sqrt": math.sqrt, "log": math.log,
    "log2": math.log2, "exp": math.exp, "sin": math.sin, "cos": math.cos,
    "min": min, "max": max, "floor": math.floor, "ceil": math.ceil,
}


def compile_formula(formula: str, *, variables=("x", "y")) -> list:
    if not formula.isascii() or "#" in formula or "\n" in formula:
        raise ValueError("Use a single line of arithmetic")
    try:
        root = ast.parse(formula.strip().replace("^", "**"), mode="eval")
    except (SyntaxError, ValueError) as exc:
        raise ValueError("Invalid formula") from exc
    if sum(1 for _ in ast.walk(root)) > 100:
        raise ValueError("Formula too complex")

    def visit(node):
        if isinstance(node, ast.Name) and node.id in variables:
            return [node.id]
        if isinstance(node, ast.Constant) and type(node.value) in (float, int) and abs(node.value) <= 1e12:
            return [float(node.value)]
        if isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.USub):
            return visit(node.operand) + ["neg"]
        if isinstance(node, ast.BinOp) and type(node.op) in BINARY:
            return visit(node.left) + visit(node.right) + [BINARY[type(node.op)]]
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and not node.keywords:
            name = node.func.id
            if name in FUNCTIONS and len(node.args) == (2 if name in ("min", "max") else 1):
                return [token for arg in node.args for token in visit(arg)] + [name]
        raise ValueError("Unsupported expression")

    return visit(root.body)


def calculate(program, x, y, *, v=None, i=None):
    stack = []
    for token in program:
        if token in FUNCTIONS:
            right = stack.pop()
            args = (stack.pop(), right) if token in ("+", "-", "*", "/", "**", "min", "max") else (right,)
            value = FUNCTIONS[token](*args)
        else:
            value = {"x": x, "y": y, "v": v, "i": i}[token] if isinstance(token, str) else token
        if not math.isfinite(value) or abs(value) > 1e15:
            raise ValueError("Unbounded formula")
        stack.append(value)
    return stack[0]


class Slider(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    unit: str = Field(max_length=24)
    low: float = Field(ge=-1e9, le=1e9)
    high: float = Field(ge=-1e9, le=1e9)
    initial: float
    step: float | None = Field(default=None, gt=0, le=1e9)

    @model_validator(mode="after")
    def valid_range(self):
        if not self.low <= self.initial <= self.high or self.high <= self.low:
            raise ValueError("Invalid slider bounds")
        if self.step is not None:
            for value in (self.initial, self.high):
                steps = (value - self.low) / self.step
                if steps > 1e6 or abs(round(steps) - steps) > 1e-6:
                    raise ValueError("Slider bounds and initial must align to step")
        return self

    def samples(self):
        values = [self.low, self.initial, self.high]
        for k in range(1, 10):
            delta = (self.high - self.low) * k / 10
            values.append(self.low + (self.step * round(delta / self.step) if self.step else delta))
        return sorted(set(values))


class Simulation(BaseModel):
    title: str
    challenge: str
    assumption: str
    first: Slider
    second: Slider
    metric: str
    unit: str
    formula: str = Field(min_length=1, max_length=240)
    source_id: str

    @model_validator(mode="after")
    def validate_model(self):
        program = compile_formula(self.formula)

        try:
            rows = [[calculate(program, x, y) for x in self.first.samples()] for y in self.second.samples()]
        except ArithmeticError as exc:
            raise ValueError("Invalid domain for sliders") from exc
        if not any(len(set(row)) > 1 for row in rows) or all(row == rows[0] for row in rows):
            raise ValueError("Both sliders must affect the output")
        return self
