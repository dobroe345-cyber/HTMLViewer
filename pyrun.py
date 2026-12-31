"""Запуск Python-игр (pygame) в браузере.

Обычный цикл `while True:` заморозил бы страницу, поэтому перед запуском код
переделывается: после pygame.display.flip()/update() игра уступает кадр браузеру,
а функции с таким циклом становятся async.
"""
import ast
import asyncio
import inspect
import time

_pace = {'fps': 60.0, 'last': 0.0}


async def __frame__(result=None):
    wait = 1.0 / _pace['fps'] - (time.monotonic() - _pace['last'])
    await asyncio.sleep(max(wait, 0))
    _pace['last'] = time.monotonic()
    return result


def __tick__(clock, fps=0, *rest):
    if fps:
        _pace['fps'] = float(fps)
    return clock.tick()          # без ожидания: паузу делает __frame__


async def __sleep__(ms):
    await asyncio.sleep(ms / 1000)
    return int(ms)


async def __aw__(value):
    return await value if inspect.isawaitable(value) else value


def _call(name, args):
    return ast.Call(func=ast.Name(id=name, ctx=ast.Load()), args=args, keywords=[])


def _owner(func):
    value = func.value
    return value.attr if isinstance(value, ast.Attribute) else getattr(value, 'id', '')


class _Primitives(ast.NodeTransformer):
    """display.flip(), clock.tick(), time.delay(), asyncio.run()"""

    def visit_Lambda(self, node):
        return node

    def visit_Await(self, node):
        if isinstance(node.value, ast.Call):
            self.generic_visit(node.value)
        else:
            self.generic_visit(node)
        return node

    def visit_Call(self, node):
        self.generic_visit(node)
        func = node.func
        if not isinstance(func, ast.Attribute):
            return node
        owner = _owner(func)
        if func.attr in ('flip', 'update') and owner == 'display':
            return ast.Await(value=_call('__frame__', [node]))
        if func.attr in ('tick', 'tick_busy_loop'):
            return ast.Call(func=ast.Name(id='__tick__', ctx=ast.Load()),
                            args=[func.value, *node.args], keywords=[])
        if func.attr in ('delay', 'wait') and owner == 'time' and node.args:
            return ast.Await(value=_call('__sleep__', node.args[:1]))
        if func.attr == 'run' and owner == 'asyncio' and node.args:
            return ast.Await(value=node.args[0])
        return node


def _has_await(function):
    stack = list(function.body)
    while stack:
        node = stack.pop()
        if isinstance(node, ast.Await):
            return True
        if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda, ast.ClassDef)):
            stack.extend(ast.iter_child_nodes(node))
    return False


class _AwaitCalls(ast.NodeTransformer):
    def __init__(self, names):
        self.names = names

    def visit_Lambda(self, node):
        return node

    def visit_FunctionDef(self, node):
        if node.name.startswith('__'):
            return node
        return self.generic_visit(node)

    def visit_Await(self, node):
        self.generic_visit(node.value)
        return node

    def visit_Call(self, node):
        self.generic_visit(node)
        name = getattr(node.func, 'id', None) or getattr(node.func, 'attr', None)
        if name in self.names:
            return ast.Await(value=_call('__aw__', [node]))
        return node


def transform(source, filename='main.py'):
    tree = _Primitives().visit(ast.parse(source, filename))
    done = set()
    while True:
        names = set()
        for node in ast.walk(tree):
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) \
                    and not node.name.startswith('__') and _has_await(node):
                names.add(node.name)
        if not names - done:
            break
        tree = _AwaitCalls(names - done).visit(tree)
        done |= names

    class _Async(ast.NodeTransformer):
        def visit_FunctionDef(self, node):
            self.generic_visit(node)
            if _has_await(node) and not node.name.startswith('__'):
                return ast.copy_location(ast.AsyncFunctionDef(**dict(ast.iter_fields(node))), node)
            return node

    return ast.fix_missing_locations(_Async().visit(tree))


async def run(source, filename='main.py'):
    code = compile(transform(source, filename), filename, 'exec', flags=ast.PyCF_ALLOW_TOP_LEVEL_AWAIT)
    env = {'__name__': '__main__', '__file__': filename, '__frame__': __frame__,
           '__tick__': __tick__, '__sleep__': __sleep__, '__aw__': __aw__}
    try:
        result = eval(code, env)
        if inspect.iscoroutine(result):
            await result
    except SystemExit:
        pass
