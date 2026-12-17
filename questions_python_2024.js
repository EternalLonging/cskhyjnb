// 题目与判分采用《Python 语言程序设计 2024–2025（1）题库》扫描件。
// 与 Python 3 行为有出入的原卷答案，在题解中注明。
{
  const course = 'Python 语言程序设计';
  const source = 'Python 语言程序设计 2024–2025（1）题库';
  const bank = window.QUESTION_BANK ||= [];
  const inline = text => '`' + text + '`';
  const block = text => '\n\n```\n' + text + '\n```';
  const add = (section, number, type, topic, text, answer, reference, options = []) => {
    bank.push({
      id: 'python-2024-2025-1-' + section + '-' + number,
      course, source, source_stem: source, topic,
      subtopic: { choice: '选择题', judge: '判断题', fill: '填空题' }[section],
      number, type, text, answer, reference,
      options: options.map((text, index) => ({ label: 'ABCD'[index], text })),
      lockOptions: section !== 'fill',
      ...(section === 'fill' ? { exactFill: true } : {}),
    });
  };
  const basics = '基础语法与内置函数';
  const strings = '字符串与编码';
  const flow = '分支、循环与异常';
  const containers = '列表、元组、字典与集合';
  const functions = '函数与作用域';
  const files = '文件与常用库';
  const choice = (number, topic, text, options, answer, reference) => {
    add('choice', number, answer.length > 1 ? 'multiple' : 'single', topic, text, answer, reference, options);
  };
  const codeChoice = (number, topic, text, code, options, answer, reference, afterCode = '') => {
    choice(number, topic, text + block(code) + (afterCode ? '\n\n' + afterCode : ''), options, answer, reference);
  };
  const output = '下面代码的输出结果是';

  choice(1, functions, '下面哪个关键字用来定义函数？',
    ['def', 'define', 'function', 'class'].map(inline), 'A', '`def` 定义函数，`class` 定义类。');
  choice(2, basics, '下面属于 Python 内置对象的有哪些？',
    ['str', 'list', 'dict', 'set'].map(inline), 'ABCD', '四项分别是字符串、列表、字典和集合的内置类型。');
  choice(3, basics, '下面属于合法变量名的有哪些？',
    ['max', 'while', 'age', 'name'].map(inline), 'CD', '原卷答案为 C、D。按 Python 语法，A 的 `max` 也是合法变量名，但用它赋值会遮蔽同名内置函数。`while` 是保留字。');
  choice(4, basics, '下面属于合法数字的有哪些？',
    ['0b1101', '0o784', '0xb2', '789'].map(inline), 'ACD', '八进制只允许数字 0 到 7，因此 `0o784` 不合法。');
  choice(5, basics, '下面哪些是正确的 Python 标准库对象导入语句？',
    ['import math.sin as sin', 'from math import sin', 'import math.*', 'from math import *'].map(inline), 'BD', '`sin` 是 `math` 的属性。可以按名称导入，也可用通配符导入非私有名称。');
  codeChoice(6, functions, '已知函数定义如下，',
    'def func(x, y, z=None):\n    pass',
    ['func(3, 4)', 'func(3, 4, 5)', "func(*'abc')", "func(**{'x': 3, 'y': 4, 'z': 5})"].map(inline), 'ABCD',
    '`z` 有默认值。`*` 展开可迭代对象为位置参数，`**` 展开映射为关键字参数。', '那么下面调用语句有哪些是合法的？');
  choice(7, functions, '下面可以使用 lambda 表达式的场合有哪些？',
    ['`max()` 的 `key` 参数', '`min()` 的 `key` 参数', '`sorted()` 的 `key` 参数', '`map()` 的第一个参数'],
    'ABCD', '这四处都接收可调用对象，可以传入由 `lambda` 创建的函数。');
  choice(8, basics, '下面是 Python 语言续行符的是：',
    ['/', '#', '\\', '%'].map(inline), 'C', '反斜杠用于显式续行。括号内还支持隐式续行。');
  choice(9, basics, '下面是 `eval()` 函数作用的是：',
    ['去掉参数中最外侧一对引号，含单引号或双引号，当作 Python 语句执行',
     '去掉参数中元素两侧所有引号，含单引号或双引号，当作 Python 语句执行',
     '直接将参数中元素当作 Python 语句执行', '在参数两侧增加一对单引号，当作 Python 语句执行'],
    'A', '原卷选 A，但表述不严谨。`eval()` 对传入字符串中的表达式求值，例如 `eval("1 + 2")` 返回 `3`。赋值等普通语句不能这样执行。');
  choice(10, basics, '下面属于 `import` 保留字作用的是：',
    ['引入程序之外的功能库', '改变当前程序的命名空间', '每个程序都必须有这个保留字', '当调用函数时需要使用该保留字'],
    'A', '原卷选 A。`import` 的主要用途是导入模块或其中的对象，导入时也会绑定相应的名称。');
  codeChoice(11, strings, '给出如下代码', 'TempStr = "Hello World"',
    ['print(TempStr[-5:0])', 'print(TempStr[-5:-1])', 'print(TempStr[-4:-1])', 'print(TempStr[-5:])'].map(inline),
    'D', '`[-5:]` 从倒数第五个字符切到字符串末尾。', '可以输出“World”子串的是');
  choice(12, basics, 'Python 语言中，以下表达式输出结果为 11 的选项是',
    ['print(eval("1" + 1))', 'print(eval("1+1"))', 'print(1+1)', 'print(eval("1" + "1"))'].map(inline),
    'D', '两个字符串先拼成 `"11"`，再通过 `eval()` 得到整数 11。');
  choice(13, strings, '利用 `print()` 格式化输出，哪个选项用于控制浮点数的小数点后两位输出？',
    ['{.2}', '{:.2}', '{.2f}', '{:.2f}'].map(inline), 'D', '`f` 指定定点格式，`.2` 指定小数位数。');
  codeChoice(14, strings, '', 'name = "Python语言程序设计课程"\nprint(name[0], name[2:-2], name[-1])',
    ['P thon语言程序设计 程', 'P thon语言程序设计 课', 'P thon语言程序设计课 程', 'P thon语言程序设计课 课'].map(inline),
    'A', '`[2:-2]` 去掉前两个字符和末尾两个字符，`print()` 默认以空格分隔参数。', '哪个选项是上面代码的执行结果？');
  codeChoice(15, strings, '', "s = 'PYTHON'\nprint('{0:3}'.format(s))",
    ['`PYT`', '`PYTH`', '`PYTHON`', block('      PYTHON')], 'C',
    '宽度 3 是最小字段宽度，不会截断字符串。', '下面选项是上面代码的执行结果？');
  codeChoice(16, basics, output, 'print(round(0.1 + 0.2, 1) == 0.3)',
    ['True', '0', 'False', '1'].map(inline), 'A', '舍入后得到 0.3，比较结果为 `True`。');
  codeChoice(17, basics, output, 'x = 10\ny = 4\nprint(x / y, x // y)',
    ['2 2.5', '2.5 2', '2 2', '2.5 2.5'].map(inline), 'B', '`/` 执行普通除法，`//` 执行向下取整除法。');
  codeChoice(18, basics, output, 'x = 12.34\nprint(type(x))',
    ["<class 'bool'>", "<class 'float'>", "<class 'complex'>", "<class 'int'>"].map(inline), 'B', '带小数点的数值字面量 `12.34` 是浮点数。');
  codeChoice(19, flow, '', 'for var in ___:\n    print(var)',
    ['range(0, 10)', '(1;2;3;4;5)', '"Hello"', '(1, 2, 3)'].map(inline), 'B',
    '元组用逗号分隔元素，分号不能在这里使用。', '哪个选项不符合上述程序空白处的语法要求？');
  codeChoice(20, flow, '', 'k = 10000\nwhile k > 1:\n    print(k)\n    k = k / 2',
    ['1000', '15', '14', '13'], 'C', '第 14 次输出前已除以 2 共 13 次，仍大于 1。再除一次后循环结束。',
    '哪个选项给出了上述程序的输出次数？');
  choice(21, flow, '哪个选项是用来判断当前 Python 语句在分支结构中？',
    ['引号', '冒号', '缩进', '大括号'], 'C', '冒号引出语句块，随后各行的缩进决定语句块范围。');
  codeChoice(22, flow, '哪个选项是下面代码的执行结果？', 'for s in "PYTHON":\n    if s == "T":\n        continue\n    print(s, end="")',
    ['PYHON', 'PY', 'TT', 'PYTHON'].map(inline), 'A', '`continue` 跳过当前这次迭代，因此只略过字母 T。');
  choice(23, files, '哪个选项是 `random` 库中用于生成随机小数的函数？',
    ['random()', 'randint()', 'getrandbits()', 'randrange()'].map(inline), 'A', '`random.random()` 返回该范围内的浮点数，其余选项均生成整数。');
  choice(24, flow, '以下能够通过 try-except 捕获 `TypeError` 异常的语句是：',
    ['try:\n    <语句块 1>\nexcept TypeError:\n    <语句块 2>',
     'try:\n    <语句块 1>\nexcept "TypeError":\n    <语句块 2>',
     'try TypeError:\n    <语句块 1>\nexcept:\n    <语句块 2>',
     'try:\n    <语句块 1>\nexcept is "TypeError":\n    <语句块 2>'].map(block),
    'A', '`except` 后指定异常类 `TypeError`，不能用字符串替代该异常类。');
  codeChoice(25, flow, output, 'for i in range(1, 6):\n    if i % 3 == 0:\n        break\n    else:\n        print(i, end=",")',
    ['1,2,', '1,2,3,4,5,6', '1,2,3,4,5,', '1,2,3,'].map(inline), 'A', '`i` 等于 3 时，循环在打印之前终止。');
  codeChoice(26, flow, output, 'for a in ["torch", "soap", "bath"]:\n    print(a)',
    ['torch,soap,bath', 'torch\nsoap\nbath', 'torch,soap,bath,', 'torch'].map(block),
    'B', '每次 `print(a)` 输出一个元素并在末尾换行。');
  codeChoice(27, flow, '给出如下代码：', 'a = 3\nwhile a > 0:\n    a -= 1\n    print(a, end=" ")',
    ['`a -= 1` 可由 `a = a - 1` 实现', '条件 `a > 0` 如果修改为 `a < 0`，程序执行会进入死循环',
     '这段代码的输出内容为 `2 1 0`', '使用 `while` 保留字可创建无限循环'], 'B',
    '若条件改成 `a < 0`，初值 3 已使条件为假，循环一次也不执行。', '以下选项中描述错误的是：');
  choice(28, containers, '已知 `x = [1, 2]` 和 `y = [3, 4]`，那么 `x + y` 的结果是？',
    ['3', '7', '[1, 2, 3, 4]', '[4, 6]'].map(inline), 'C', '列表相加会拼接两个列表。');
  choice(29, containers, '已知 `x = [1, 2, 3]`，那么 `x * 3` 的值为：',
    ['16', '18', '[3, 6, 9]', '[1, 2, 3, 1, 2, 3, 1, 2, 3]'].map(inline), 'D', '列表乘以整数 3 会重复原序列三次。');
  choice(30, containers, "已知 `x = {1: 'a', 2: 'b', 3: 'c'}` 和 `y = {1, 3, 4}`，那么表达式 `x.keys() - y` 的值为？",
    ['`{2}`', '`{3}`', '`{1, 3}`', '表达式错误，无法计算'], 'A', '字典键视图支持集合运算，差集只保留键 2。');
  choice(31, containers, '已知 `x = {1: 3, 2: 1, 3: 1}` 和 `y = {1, 3, 4}`，那么表达式 `x.values() - y` 的值为？',
    ['`{2}`', '`{3}`', '`{1, 3}`', '表达式错误，无法计算'], 'D', '字典的值视图不支持减法，此式会抛出 `TypeError`。');
  choice(32, containers, 'S 和 T 是两个集合，哪个选项对 `S ^ T` 的描述是正确的？',
    ['S 和 T 的并运算，包括在集合 S 和 T 中的所有元素', 'S 和 T 的差运算，包括在集合 S 但不在 T 中的元素',
     'S 和 T 的交运算，包括同时在集合 S 和 T 中的元素', 'S 和 T 的补运算，包括集合 S 和 T 中的非相同元素'],
    'D', '原卷选 D，其中“补运算”的规范名称应为对称差，等价于 `(S - T) | (T - S)`。');
  choice(33, containers, '列表 `ls`，哪个选项对 `ls.append(x)` 的描述是正确的？',
    ['向 ls 中增加元素，如果 x 是一个列表，则可以同时增加多个元素', '只能向列表 ls 最后增加一个元素 x',
     '向列表 ls 最前面增加一个元素 x', '替换列表 ls 最后一个元素为 x'],
    'B', '`append()` 始终将参数作为一个元素追加，展开可迭代对象应使用 `extend()`。');
  choice(34, containers, '给定字典 d，哪个选项对 `d.values()` 的描述是正确的？',
    ['返回一种 `dict_values` 类型，包括字典 d 中所有值', '返回一个列表类型，包括字典 d 中所有值',
     '返回一个元组类型，包括字典 d 中所有值', '返回一个集合类型，包括字典 d 中所有值'],
    'A', 'Python 3 返回动态的值视图。');
  choice(35, containers, '二维列表 `ls = [[1, 2, 3], [4, 5, 6], [7, 8, 9]]`，哪个选项能获取其中元素 5？',
    ['ls[1][1]', 'ls[4]', 'ls[-1][-1]', 'ls[-2][-1]'].map(inline), 'A', '先取索引 1 的子列表，再取其索引 1 的元素。');
  codeChoice(36, functions, '给出如下代码：',
    'ls = ["car", "truck"]\ndef funC(a):\n    ls.append(a)\n    return\n\nfunC("bus")\nprint(ls)',
    ['`ls.append(a)` 代码中的 `ls` 是列表类型', '`ls.append(a)` 代码中的 `ls` 是全局变量',
     '`funC(a)` 中的 a 不是默认值参数', "执行代码输出结果为 `['car', 'truck']`"],
    'D', "函数修改了全局列表对象，输出 `['car', 'truck', 'bus']`。", '以下选项中描述错误的是');
  choice(37, containers, "字典 `d = {'abc': 123, 'def': 456, 'ghi': 789}`，`len(d)` 的结果是",
    ['6', '9', '12', '3'], 'D', '`len(d)` 返回字典中键值对的数量。');
  choice(38, containers, '以下选项中，不是具体的 Python 序列类型的是',
    ['列表类型', '数组类型', '元组类型', '字符串类型'],
    'B', '原卷选 B，指的是 Python 内置序列类型。标准库中的 `array.array` 也支持序列操作。');
  choice(39, containers, '对于序列 s，能够返回序列 s 中第 i 到 j（不包含 j）以 k 为步长的元素子序列的表达是',
    ['s(i, j, k)', 's[i:j:k]', 's[i, j, k]', 's[i; j; k]'].map(inline), 'B', '切片语法为 `s[start:stop:step]`，停止位置不包含在结果中。');
  choice(40, containers, '元组变量 `t = ("cat", "dog", "tiger", "human")`，`t[::-1]` 的结果是',
    ["`('human', 'tiger', 'dog', 'cat')`", "`['human', 'tiger', 'dog', 'cat']`", '运行出错',
     "`('human', 'tiger', 'dog', 'cat'}`"], 'A', '步长 −1 反向遍历，元组切片的结果仍是元组。');
  codeChoice(41, containers, output, 's = ["seashell", "gold", "pink", "brown", "purple", "tomato"]\nprint(s[4:])',
    ["['purple']", "['purple', 'tomato']", "['gold', 'pink', 'brown', 'purple', 'tomato']", "['seashell', 'gold', 'pink', 'brown']"].map(inline),
    'B', '索引从 0 开始，`s[4:]` 从第五项切到末尾。');
  codeChoice(42, containers, output, 'vlist = list(range(5))\nprint(vlist)',
    ['01234', '0,1,2,3,4,', '0;1;2;3;4;', '[0, 1, 2, 3, 4]'].map(inline), 'D', '`range(5)` 产生 0 到 4，`list()` 将这些值收集到列表。');
  codeChoice(43, strings, output, "L = [1, 2, 3, 4, 5]\ns1 = ','.join(str(n) for n in L)\nprint(s1)",
    ['1,2,3,4,5', '[1,2,3,4,5]', '1,,2,,3,,4,,5', '[1,,2,,3,,4,,5]'].map(inline),
    'A', '`join()` 只在相邻字符串之间插入一个逗号。');
  codeChoice(44, containers, output, '>>> s = {}\n>>> type(s)',
    ["<class 'list'>", "<class 'set'>", "<class 'dict'>", "<class 'tuple'>"].map(inline),
    'C', '`{}` 是空字典。空集合应写为 `set()`。');
  choice(45, containers, '给定字典 d，以下选项中对 `d.get(x, y)` 的描述正确的是',
    ['返回字典 d 中值为 y 的值，如果不存在，则返回 x', '返回字典 d 中键值对为 x:y 的值',
     '返回字典 d 中键为 x 的值，如果不存在，则返回 y', '返回字典 d 中键为 y 的值，如果不存在，则返回 y'],
    'C', '第一个参数是键，第二个参数是键不存在时使用的默认值。');
  choice(46, containers, '关于 Python 组合数据类型，以下选项中描述错误的是',
    ['组合数据类型可以分为 3 类：序列类型、集合类型和映射类型',
     'Python 组合数据类型能够将多个同类型或不同类型的数据组织起来，通过单一的表示使数据操作更有序、更容易',
     'Python 的 `str`、`tuple` 和 `list` 类型都属于序列类型', '序列类型是二维元素向量，元素之间存在先后关系，通过序号访问'],
    'D', '序列按位置排列并支持整数索引。序列可以嵌套，但不必是二维结构。');
  codeChoice(47, containers, '给出如下代码：',
    'DictColor = {"seashell": "海贝色", "gold": "金色", "pink": "粉红色",\n             "brown": "棕色", "purple": "紫色", "tomato": "西红柿色"}',
    ['print(DictColor.values())', 'print(DictColor["海贝色"])', 'print(DictColor.keys())', 'print(DictColor["seashell"])'].map(inline),
    'D', '按照键 `"seashell"` 索引字典，可取出值 `"海贝色"`。', '以下选项中能输出“海贝色”的是');
  codeChoice(48, containers, output, "list1 = [(m, n) for m in 'ABC' for n in 'ABC' if m != n]\nprint(list1)",
    ["`[('A', 'C'), ('A', 'D'), ('B', 'C'), ('B', 'D')]`", '错误',
     "`[('A', 'B'), ('A', 'C'), ('B', 'A'), ('B', 'C'), ('C', 'A'), ('C', 'B')]`",
     "`['AC', 'AD', 'BC', 'BD']`"], 'C', '先按 m、再按 n 遍历字母，只保留两个字母不同的有序对。');
  choice(49, containers, '设将单词保存在变量 word 中，使用一个字典类型 `counts = {}`，统计单词出现的次数可采用以下代码',
    ['counts[word] = counts.get(word, 0) + 1', 'counts[word] = counts[word] + 1',
     'counts[word] = counts.get(word, 1) + 1', 'counts[word] = 1'].map(inline),
    'A', '首次出现时以 0 为旧计数，后续出现则在原计数上加 1。');
  codeChoice(50, containers, '下面代码的执行结果是', "knights = {'gallahad': 'the pure', 'robin': 'the brave'}\nfor k, v in knights.items():\n    print(k, v)",
    ['gallahad, the pure\nrobin, the brave', 'gallahad the pure\nrobin the brave',
     'the pure gallahad\nthe brave robin', 'the pure, gallahad\nthe brave, robin'].map(block),
    'B', '字典按插入顺序迭代，两个参数之间是一个空格。');
  choice(51, containers, '下面关于字典的描述错误的是：',
    ['字典中键值对存在顺序', '字典是键值对的集合', '字典表达了一种映射关系', '键与值之间采用冒号分隔，键值对之间采用逗号分隔'],
    'A', '原卷选 A。从 Python 3.7 起，字典保留键的插入顺序，因此 A 在现代 Python 中成立。');
  choice(52, containers, '列表 ls，哪个选项对 `ls.extend(x)` 的描述是正确的？',
    ['向 ls 中增加元素，如果 x 是一个列表，则可以同时增加多个元素', '只能向列表 ls 最后增加一个元素 x',
     '向列表 ls 最前面增加一个元素 x', '替换列表 ls 最后一个元素为 x'], 'A', '`extend()` 迭代参数，一项一项追加。');
  codeChoice(53, functions, '下面代码的输出结果为？', 'nums = [1, 2, 3, 4, 10, 11, 12]\nprint(max(nums, key=lambda num: (-len(str(num)), num)))',
    ['1', '4', '10', '12'], 'B', '按元组逐项比较，先偏好位数较少的数，再在相同位数中选择最大的数。');
  choice(54, functions, '下面哪个选项对于函数的定义是错误的？',
    ['def vfunc(a, b=2):', 'def vfunc(a, b):', 'def vfunc(a, *b):', 'def vfunc(*a, b):'].map(inline), 'D',
    '原卷选 D。按 Python 3 语法，四个函数头都合法。D 的 `b` 是仅限关键字参数，调用时可以写成 `vfunc(b=1)`。');
  choice(55, functions, '函数定义时，以下不需要使用 `global` 声明就可能操作全局变量的类型是：',
    ['列表', '字符串', '整数', '浮点数'], 'A', '列表是可变对象，可调用方法修改其内容。重新绑定全局变量名才需要 `global`。');
  codeChoice(56, functions, '下列程序的输出结果为：', 'def f(a, b):\n    a = 4\n    return a + b\n\ndef main():\n    a = 5\n    b = 6\n    print(f(a, b), a + b)\n\nmain()',
    ['10 11', '11 11', '10 10', '11 10'].map(inline), 'A', '`f` 中的赋值只改变它自己的局部变量 a。');
  choice(57, functions, '关于函数的目的与意义，以下选项中描述错误的是',
    ['有助于采用分而治之的策略编写大型复杂程序', '程序功能抽象，以支持代码重用',
     '函数能调用未实现的函数', '使用时无须了解函数内部实现细节'],
    'C', '执行调用时，被引用的名称必须能够解析到可调用对象。');
  choice(58, functions, '关于 `return` 语句，以下选项中描述正确的是',
    ['函数可以没有 `return` 语句', '`return` 只能返回一个值',
     '函数必须有一个 `return` 语句', '函数中最多只有一个 `return` 语句'],
    'A', '原卷选 A。省略 `return` 时会返回 `None`。B 有歧义：`return a, b` 语法合法，返回的是一个包含两个元素的元组。');
  codeChoice(59, functions, '关于下面代码，以下选项中描述正确的是',
    'def fa(n, m=1):\n    s = 1\n    for i in range(1, n + 1):\n        s = s * i\n    return s // m\n\nprint(fa(m=5, n=5))',
    ['按可变参数调用', '参数按照名称传递', '执行结果为 120', '按位置参数调用'],
    'B', '`m=5, n=5` 都是关键字实参，输出为 120 // 5，即 24。');
  codeChoice(60, functions, '给出如下代码：',
    'def func(a, b):\n    c = a ** 2 + b\n    b = a\n    return c\n\na = 10\nb = 100\nc = func(a, b) + a',
    ['执行该函数后，变量 c 的值为 200', '该函数名称为 func', '执行该函数后，变量 a 的值为 10', '执行该函数后，变量 b 的值为 100'],
    'A', '函数返回 200，外层再加 10 得到 210。函数内部重新赋值不会修改全局 b。', '以下选项中描述错误的是');
  choice(61, files, '关于 Python 对文件的处理，以下选项中描述错误的是',
    ['文件使用结束后要用 `close()` 方法关闭，释放文件的使用授权', '当文件以文本方式打开时，读写按照字节流方式',
     'Python 能够以文本和二进制两种方式处理文件', 'Python 通过解释器内置的 `open()` 函数打开一个文件'],
    'B', '文本模式读写的是 `str`，二进制模式读写字节数据。');
  choice(62, files, '以下选项中，不是 Python 对文件的读操作方法的是',
    ['readtext', 'readlines', 'readline', 'read'].map(inline), 'A', '`readtext` 不是 `open()` 返回的标准文件对象的方法。');
  choice(63, files, '两次调用文件的 `write` 方法，以下选项中描述正确的是',
    ['连续写入的数据之间默认采用空格分隔', '连续写入的数据之间无分隔符',
     '连续写入的数据之间默认采用换行分隔', '连续写入的数据之间默认采用逗号分隔'],
    'B', '`write()` 不会自动加入任何分隔符。');
  codeChoice(64, files, '关于下面代码中的变量 x，以下选项中描述正确的是',
    'fo = open(fname, "r")\nfor x in fo:\n    print(x)\nfo.close()',
    ['变量 x 表示文件中的一行字符', '变量 x 表示文件中的一个字符', '变量 x 表示文件中的一组字符', '变量 x 表示文件中的全体字符'],
    'A', '直接迭代文件对象会逐行读取。');
  codeChoice(65, files, '执行如下代码：',
    'fname = input("请输入要写入的文件：")\nfo = open(fname, "w+")\nls = ["清明时节雨纷纷，", "路上行人欲断魂，", "借问酒家何处有？", "牧童遥指杏花村。"]\nfo.writelines(ls)\nfo.seek(0)\nfor line in fo:\n    print(line)\nfo.close()',
    ['`fo.seek(0)` 这行代码可以省略，不影响输出效果', '代码主要功能为向文件写入一个列表类型，并打印输出结果',
     '`fo.writelines(ls)` 将元素全为字符串的 ls 列表写入文件', '执行代码时，从键盘输入“清明.txt”，则清明.txt 被创建'],
    'A', '写完后文件位置在末尾，必须定位回开头才能读取刚写入的内容。这里写入的是列表中的字符串。', '以下选项中描述错误的是');
  choice(66, files, '关于 Python 文件的 `+` 打开模式，以下选项中描述正确的是',
    ['只读模式', '与 r/w/a/x 一同使用，在原功能基础上增加同时读写功能', '追加写模式', '覆盖写模式'],
    'B', '`+` 启用读写更新模式，创建、截断或追加等行为仍由主模式决定。');

  const judge = (number, topic, text, correct, reference) => {
    add('judge', number, 'single', topic, text, correct ? 'A' : 'B', reference, ['正确', '错误']);
  };

  judge(1, basics, '不论输入什么内容，内置函数 `input()` 都返回字符串。', true,
    '即使用户输入数字，`input()` 的返回值也是字符串。读到文件末尾时则会抛出 `EOFError`。');
  judge(2, basics, 'Python 变量使用前必须先声明，并且一旦声明就不能在当前作用域内改变其类型。', false,
    '无需声明名称的类型，名称可以重新绑定到不同类型的对象。');
  judge(3, basics, '在 Python 程序中可以使用 `if` 作为变量名。', false, '`if` 是保留字，不能作为变量名。');
  judge(4, basics, '表达式 `len(map(str, range(5)))` 的值为 5。', false,
    'Python 3 中 `map()` 返回迭代器，没有长度，直接调用 `len()` 会抛出 `TypeError`。');
  judge(5, basics, 'Python 中的整数不能太大，例如表达式 `9999**99` 的值就无法计算。', false,
    'Python 整数支持任意精度，受实际可用资源限制。这个幂可以正常计算。');
  judge(6, basics, '在 Python 中，不需要事先声明变量名及其类型，使用赋值语句可以直接创建任意类型的变量，变量的类型取决于等号右侧表达式值的类型。', true,
    '赋值建立名称与对象的绑定，类型属于对象。');
  judge(7, basics, '写代码时应尽量减少空行和空格，让代码紧凑一些。', false,
    'PEP 8 建议合理使用空行和空格来区分代码结构并提高可读性。');
  judge(8, basics, '在函数定义、类定义、选择结构、循环结构、异常处理结构和 `with` 语句等结构中，对应的函数体或语句块都必须有相应的缩进。', true,
    '原卷判正确，描述的是另起一行的语句块。简单语句有时可以与冒号写在同一行，例如 `if True: pass`。');
  judge(9, containers, '列表对象的 `pop()` 方法用来删除列表中指定位置上的元素，该方法返回值为 `None`。', false,
    '`list.pop(i)` 返回被移除的元素，不传索引时移除末尾元素。');
  judge(10, containers, '内置函数 `sorted()` 的返回值是列表。', true, '`sorted()` 返回一个新的排序列表。');
  judge(11, containers, '表达式 `[5 for _ in range(3)]` 的值为 `[5]`。', false,
    '循环执行三次，每次添加一个 5，结果是 `[5, 5, 5]`。');
  judge(12, containers, '表达式 `[index for index, value in enumerate([3, 5, 3, 7]) if value == 3]` 的值是 `[1, 3]`。', false,
    '`enumerate()` 默认从 0 开始编号，因此结果是 `[0, 2]`。');
  judge(13, containers, '下面代码的输出结果为 `[1, 2, [3, 4], 5]`。' + block('x = [1, 2, [3, 4], 3, 5]\nx.remove(3)\nprint(x)'),
    true, '`remove(3)` 删除外层列表中第一个等于 3 的元素，不进入内层列表。');
  judge(14, containers, '表达式 `sum((i**2 for i in range(3)))` 的值为 5。', true, '平方和是 0² + 1² + 2² = 5。');
  judge(15, containers, '元组一旦定义之后，元素的数量和每个元素的引用都不能变了，不能增加和删除元素，也不能修改已有元素的引用，所以说元组是不可变的。', true,
    '元组本身不可变。其中引用的可变对象仍可能被原地修改。');
  judge(16, containers, '字典中的“键”不允许重复，“值”可以重复。', true, '对同一个键再赋值会覆盖原有的值。');
  judge(17, containers, '包含列表的元组可以作为字典的“键”。', false, '列表不可哈希，包含列表的元组也不可哈希。');
  judge(18, containers, '字典对象支持元素迭代，可以将其转换为列表或元组，也可以使用 `for` 循环遍历其中的元素。在这样的场合中，默认情况下是遍历字典的“键”，如果需要遍历字典的元素必须使用字典对象的 `items()` 方法明确说明，如果需要遍历字典的“值”则必须使用字典对象的 `values()` 方法明确说明。', true,
    '原卷判正确。`items()` 和 `values()` 是直接迭代键值对和值的常见方法。也可以先遍历键，再通过 `d[key]` 访问值。');
  judge(19, containers, "`x = dict.fromkeys('abcd', 3)`，那么执行语句 `x['a'] = x['a'] + 1` 之后，表达式 `x['a']` 的值为 4。", true,
    '键 a 对应的值原为 3，加 1 后重新绑定到 4。');
  judge(20, containers, '表达式 `type(set()) == type({})` 的值为 `True`。', false, '`set()` 是空集合，`{}` 是空字典。');
  judge(21, containers, "已知 `data = {'red', 'green', 'blue'}`，那么 `data[1]` 的值为 `'green'`。", false,
    '集合不支持按下标访问，`data[1]` 抛出 `TypeError`。');
  judge(22, containers, '执行语句 `x = {1: 3}` 之后，变量 x 的类型是字典。', true, '大括号中的 `1: 3` 是一个键值对。');
  judge(23, containers, '集合中的元素不允许重复。', true, '对集合多次加入相等的元素，集合中仍只有一个对应元素。');
  judge(24, containers, '集合中的元素是无序的。', true, '集合不是有序序列，其迭代顺序不应作为程序约定。');
  judge(25, containers, '集合不支持使用下标访问特定位置上的元素。', true, '集合没有序列索引。');
  judge(26, containers, '使用集合的 `add()` 方法增加元素时，如果元素已存在，会自动忽略该操作。', true, '`add()` 不会增加重复元素。');
  judge(27, containers, '使用集合的 `pop()` 方法弹出元素时，如果集合中没有该元素，抛出异常。', true,
    '原卷判正确。Python 的 `set.pop()` 不接受元素参数，会移除并返回任意一个元素，集合为空时抛出 `KeyError`。要删除指定元素，应使用 `remove(x)`。');
  judge(28, containers, '语句 `x = (3,)` 执行后 x 的值为 3。', false, '逗号构造单元素元组，`(3,)` 和整数 3 是不同的对象。');
  judge(29, containers, '表达式 `set([1, 2, 3]) == {1, 3, 2}` 的值为 `True`。', true, '两个集合含有相同元素，顺序不参与比较。');
  judge(30, strings, '表达式 ' + inline(String.raw`'m\n\o\p\qn'.count('n')`) + ' 的值为 1。', true,
    '原卷判正确。`\\n` 是换行符，字符串末尾还有一个字母 n。原式也包含未识别的转义序列，在较新 Python 版本中可能产生警告。');
  judge(31, strings, "表达式 `'abababab'.count('aba')` 的值为 3。", false,
    '`str.count()` 只统计不重叠的匹配，结果为 2。');
  judge(32, strings, '在 UTF-8 编码中一个常见汉字需要占用 3 个字节。', true, '例如 `len("中".encode("utf-8"))` 为 3。');
  judge(33, strings, '在 GBK 和 CP936 编码中一个汉字需要 2 个字节。', true, '例如“中”使用这两种编码都是两个字节。');
  judge(34, strings, '字符串方法 `replace()` 对字符串进行原地修改，没有返回值。', false,
    '字符串不可变。`replace()` 返回替换后的字符串。');
  judge(35, strings, "表达式 `'abcd'.index('e')` 的值为 -1。", false,
    '`index()` 找不到子串时抛出 `ValueError`，`find()` 找不到时才返回 −1。');
  judge(36, strings, "`len('a,,b'.split(','))` 的值为 3。", true,
    "结果列表是 `['a', '', 'b']`，连续的分隔符之间有一个空字段。");
  judge(37, strings, "已知 `x = 'abcddcefag'`，那么表达式 `''.join(sorted(set(x), key=x.rindex))` 的值为 `'bdcefag'`。", true,
    '去重后按各字符最后一次出现的索引升序排列。');
  judge(38, flow, '在没有导入标准库 math 的情况下，语句 `x = 3 or math.sqrt(9)` 也可以正常执行，并且执行后 x 的值为 3。', true,
    '`or` 的左操作数 3 为真，直接返回 3，右操作数不求值。');
  judge(39, flow, '如果仅仅是用于控制循环次数，那么使用 `for i in range(20)` 和 `for i in range(20, 40)` 的作用是等价的。', true,
    '两者都包含 20 个数，起始值和产生的具体数值不同。');
  judge(40, flow, '在 Python 中，循环结构必须带有 `else` 子句。', false, '循环的 `else` 是可选的。');
  judge(41, flow, '带有 `else` 子句的循环结构如果因为执行了 `break` 语句而退出的话，则会执行 `else` 子句中的代码。', false,
    '循环通过 `break` 提前退出时，跳过循环的 `else`。');
  judge(42, flow, '在条件表达式中不允许使用赋值运算符“=”，会提示语法错误。', true,
    '相等比较用 `==`；赋值表达式使用另一个符号 `:=`。');
  judge(43, flow, '假设共有鸡、兔 30 只，脚 90 只，编写程序求鸡、兔各有多少只。对于求解这个问题，下面的两段代码功能相同，结果都是对的。' +
    '\n\n（1）' + block('for ji in range(0, 31):\n    if 2 * ji + (30 - ji) * 4 == 90:\n        print(ji, 30 - ji)\n        break') +
    '\n\n（2）' + block('for ji in range(0, 31):\n    if 2 * ji + (30 - ji) * 4 == 90:\n        print(ji, 30 - ji)'),
    true, '只有鸡 15 只、兔 15 只满足条件，所以两段程序都只打印一次 `15 15`。');
  judge(44, flow, '在 Python 中，作为条件表达式时，`[3]` 和 `{5}` 是等价的，都表示条件成立，所以表达式 `[3] == {5}` 的值为 `True`。', false,
    '两个对象的真值相同并不代表对象相等。该比较结果为 `False`。');
  judge(45, flow, '选择结构必须带有 `else` 或 `elif` 子句，不能只有一个 `if` 子句。', false, '一个带语句块的 `if` 可以独立存在。');
  judge(46, flow, '在 Python 中，`else` 只有选择结构这一种用法，在其他场合不允许使用 `else` 关键字。', false,
    '`for`、`while` 和 `try` 也可以带 `else`。');
  judge(47, flow, '在选择结构中，假设 data 是列表，那么“`if not data:`”和“`if len(data) == 0:`”这两种形式的判断是等价的，并且一般推荐使用第一种。', true,
    '普通空列表的真值为假。检查是否为空时，通常直接测试列表的真值。');
  judge(48, flow, '关键字 `break` 和 `continue` 只能用于循环结构中，不能在循环结构之外使用。', true,
    '二者必须位于循环体内，不能跨越函数或类的定义边界。');
  judge(49, flow, '循环结构 `for item in map(str, range(8, 5)): pass` 中，`pass` 语句执行次数为 0。', true,
    '`range(8, 5)` 的默认步长为正，产生空序列。');
  judge(50, files, 'Python 源程序文件是文本文件。', true, '通常以 .py 为扩展名，内容是可解码的源代码文本。');
  judge(51, files, '文件对象的 `readline()` 方法只适用于文本文件，用于二进制模式打开的文件时会出错。', false,
    '二进制模式的标准文件对象也支持 `readline()`，返回的是 `bytes`。');
  judge(52, files, '`openpyxl` 是 Python 用于操作 Excel 文件的扩展库。', true,
    '`openpyxl` 面向 Office Open XML 工作簿格式，例如 .xlsx。');
  judge(53, files, '`python-docx` 是 Python 用于操作 Word 文件的扩展库。', true,
    '`python-docx` 支持 .docx 文档的读取、创建和修改。');
  judge(54, files, '标准库 `os.path` 中用来判断指定路径是否为文件的函数是 `isfile()`。', true,
    '`isfile()` 检查的是普通文件，它也会跟随符号链接。');
  judge(55, files, '标准库 `os.path` 中用来判断指定路径是否为文件夹的函数是 `exists()`。', false,
    '应使用 `os.path.isdir()` 判断目录。`exists()` 也会对存在的文件返回 `True`。');
  judge(56, files, '`os` 标准库中用来给文件重命名的函数是 `rename()`。', true, '传入源路径和目标路径即可重命名。');
  judge(57, files, '标准库 `os` 中的函数 `getcwd()` 可以用来获取当前工作文件夹的路径。', true,
    '获取的是进程的当前工作目录，可能与脚本所在目录不同。');

  // 原卷把填空题接在判断题后连续编号，第 63 题答案留白，不纳入自动判分。
  // 63、表达式 {1, 2, 3} < {1, 2, 4} 的值为________。
  const fill = (number, topic, expression, answer, reference, blank = '为') => {
    add('fill', number, 'fill', topic, '表达式 ' + inline(expression) + ' 的值' + blank + '________。', answer, reference);
  };
  fill(58, containers, '[3] in [5, 7, 3]', 'False',
    '`False`。外层列表包含整数 3，不包含列表 `[3]`。', '是');
  fill(59, containers, '{1, 2, 3, 4} - {3, 4, 5}', '{1, 2}|{1,2}|{2, 1}|{2,1}',
    '`{1, 2}` 或 `{2, 1}`。两种元素顺序都对，结果是集合。', '是');
  fill(60, basics, 'round(3.14, 3)', '3.14', '`3.14`。`round()` 返回数值。');
  fill(61, basics, 'abs(-3)', '3',
    '`3`。`abs()` 返回绝对值。');
  fill(62, containers, '{1, 2, 3} & {3, 4, 5}', '{3}',
    '`{3}`。交集只含两个集合共有的元素 3。');
}
