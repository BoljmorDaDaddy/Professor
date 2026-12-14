"""Typed, source-linked scene descriptions. Model output never becomes executable code."""
from itertools import product
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, model_validator

from backend.app.simulation import Simulation, calculate, compile_formula

Label = Annotated[str, Field(min_length=1, max_length=60)]
Caption = Annotated[str, Field(min_length=1, max_length=480)]
Expression = Annotated[str, Field(min_length=1, max_length=200)]


class SceneData(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, coerce_numbers_to_str=True)


class Step(SceneData):
    action: Caption
    positions: list[int] = Field(min_length=1, max_length=10)


class Route(SceneData):
    name: Label
    steps: list[Step] = Field(min_length=2, max_length=10)


class Walkthrough(SceneData):
    mode: Literal["process"]
    title: Caption
    challenge: Caption
    assumption: Caption
    source_id: str
    places: list[Label] = Field(min_length=2, max_length=6)
    items: list[Label] = Field(min_length=1, max_length=10)
    routes: list[Route] = Field(min_length=1, max_length=4)

    @model_validator(mode="after")
    def check_paths(self):
        for labels in (self.items, self.places, [route.name for route in self.routes]):
            if len(set(labels)) != len(labels):
                raise ValueError("Use distinct names for places, items and routes")
        for route in self.routes:
            for step in route.steps:
                if len(step.positions) != len(self.items) or not all(1 <= p <= len(self.places) for p in step.positions):
                    raise ValueError("Give one valid 1-based place per item in each step")
            if all(s.positions == route.steps[0].positions for s in route.steps):
                raise ValueError("At least one item must move in each route")
        return self


class Layer(SceneData):
    label: Label
    shape: Literal["dot", "box", "person", "server", "packet", "line", "arrow", "ring", "polyline"]
    x: Expression
    y: Expression
    x2: Expression | None = None
    y2: Expression | None = None
    size: Expression = "2"
    repeat: int = Field(default=1, ge=1, le=40)

    def compile(self):
        if self.shape == "polyline" and self.repeat < 2:
            raise ValueError("A polyline needs at least two points using repeat")
        if self.shape == "person" and self.label.lower().split()[-1] in {"block", "mass", "box", "cube", "ball", "object"}:
            raise ValueError("Use box or dot for an object, not a person")
        line = self.shape in ("line", "arrow")
        if line != (self.x2 is not None) or line != (self.y2 is not None):
            raise ValueError("Only lines and arrows require x2 and y2")
        return {key: compile_formula(expression, variables=("x", "y", "v", "i"))
                for key in ("x", "y", "x2", "y2", "size")
                if (expression := getattr(self, key)) is not None}


class Canvas(Simulation):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    mode: Literal["canvas"]
    layers: list[Layer] = Field(min_length=2, max_length=10)

    def compiled(self):
        if sum(layer.repeat for layer in self.layers) > 100:
            raise ValueError("Use at most 100 objects")
        output = self.model_dump(exclude_none=True)
        program = output["program"] = compile_formula(self.formula)
        varies = [False, False]
        # Keep the camera fixed while dragging, allowing for marks near the edges.
        left, top, right, bottom = 150, 90, -50, -30
        for layer, data in zip(self.layers, output["layers"], strict=True):
            expressions = data["programs"] = layer.compile()
            # Sample each object over the slider domain. The client also guards intermediate values.
            for i in range(layer.repeat):
                by_x, by_y = {}, {}
                for x, y in product(self.first.samples(), self.second.samples()):
                    v = calculate(program, x, y)
                    point = {k: calculate(ops, x, y, v=v, i=i) for k, ops in expressions.items()}
                    if not all((-50 <= n <= 150 if k.startswith("x") else -30 <= n <= 90 if k.startswith("y") else 0 <= n <= 15)
                               for k, n in point.items()):
                        raise ValueError(f"Layer {layer.label} must stay within 0..100 horizontally, 0..60 vertically, size 0..15")
                    radius = point["size"]
                    x2, y2 = point.get("x2", point["x"]), point.get("y2", point["y"])
                    left = min(left, min(point["x"], x2) - radius)
                    top = min(top, min(point["y"], y2) - radius)
                    right = max(right, max(point["x"], x2) + radius)
                    bottom = max(bottom, max(point["y"], y2) + radius)
                    state = point if point["size"] else {}
                    varies[0] |= by_y.setdefault(y, state) != state
                    varies[1] |= by_x.setdefault(x, state) != state
        if not all(varies):
            raise ValueError("Each slider must visibly change at least one layer")
        output["view"] = [left-4, top-4, right-left+8, bottom-top+8]
        return output


SCENE = TypeAdapter(Annotated[Canvas | Walkthrough, Field(discriminator="mode")])


def parse_scene(raw: str, sources: dict) -> dict:
    if len(raw) > 24000:
        raise ValueError("Scene too long")
    item = SCENE.validate_json(raw)
    if item.source_id not in sources:
        raise ValueError("Copy an exact source_id from passages")
    return item.compiled() if isinstance(item, Canvas) else item.model_dump()


SCENE_PROMPT = """Design an interactive visual for this particular question, using the cited lesson.
Return one JSON object. Choose one of the formats below. Include title, challenge (one short experiment),
assumption (two short sentences explaining the mechanism and simplifications, no internal coordinates,
indices, drawing instructions or JSON details), and source_id (an exact passage key).
Choose process for algorithms, systems, decisions, conceptual topics and anything without a meaningful
two-input formula. Do not invent numerical laws. Use the learner's own topic, not these example subjects.

PROCESS example:
{"mode":"process","title":"Mail sorting","challenge":"Compare where the parcel ends up.",
"assumption":"One delivery round.","source_id":"COPY_PASSAGE_ID",
"places":["Mailbox","Sorting hub","Home","Returns"],"items":["Letter","Parcel"],
"routes":[{"name":"Delivered","steps":[{"action":"Both are collected.","positions":[1,1]},
{"action":"The parcel is sorted first.","positions":[1,2]},{"action":"It reaches home.","positions":[2,3]}]},
{"name":"Bad address","steps":[{"action":"Mail enters the hub.","positions":[2,2]},
{"action":"Only the letter has an address, so the parcel returns.","positions":[3,4]}]}]}
Use 2-6 short place names and 1-10 distinct named items that move between them. Each step's positions
lists the 1-based place number of EVERY item in order. Use 2 contrasting routes of 3-7 meaningful steps
when possible. Start before the first move. Explain the cause and consequence in each action.
Do not ask the learner to perform actions beyond switching routes, playing or stepping. No code.

CANVAS example:
{"mode":"canvas","title":"Motion","challenge":"Double the speed and watch the point.",
"assumption":"Speed is constant.","source_id":"COPY_PASSAGE_ID",
"first":{"name":"Speed","unit":"m/s","low":1,"high":8,"initial":4},
"second":{"name":"Time","unit":"s","low":0,"high":10,"initial":5},
"metric":"Distance","unit":"m","formula":"x*y","layers":[
{"shape":"line","label":"Track","x":"10","y":"32","x2":"90","y2":"32","size":"0.5"},
{"shape":"dot","label":"Moving point","x":"10+v","y":"28","size":"3"}]}
For quantitative topics create a meaningful spatial model, not another graph. Design 3-7 layers
with short labels. Give a visual reference and show how both controls affect the objects.
The drawing area is 100 wide by 60 high, origin top left, y increases down. Center objects away from
the boundaries. Layers draw in order. Shapes: dot, box, person, packet, server, ring, line, arrow, polyline.
Use person only for actual people. Use box for a block. Make the motion easy to see across the available
area. Connect components that touch. For a continuous curve, wave, zigzag or coil use polyline:
repeat specifies the point count and the x and y expressions give point coordinates using index i.
Only line/arrow take x2 and y2. Size is radius or line thickness in 0..15, zero hides. A layer can
repeat 1-40 times (integer repeat), i is its zero-based index. Use at most 100 objects in total.
Use strings of arithmetic for coordinates and size. The main formula must depend on BOTH sliders x
and y. In layers v is the main result. Use only + - * / **, min(a,b), max(a,b), abs, sqrt, floor,
ceil, log, log2, exp, sin, cos, numbers and parentheses. No conditionals or code. Stay finite and
inside bounds for ALL inputs. Choose continuous sliders or add step:1 for integer counts.
No other fields, scripts, HTML, URLs or markdown. Never claim the simulation actually happened."""
