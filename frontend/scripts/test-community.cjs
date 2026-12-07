const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

// Exercise the real component and handlers, with only native views / network hooks replaced.
function screen(glitchId, user = {user_id: "reader"}) {
  const values = [], requests = [], submits = [], mutations = [];
  let slot;
  const react = {useState(initial) {
    const i = slot++;
    if (!(i in values)) values[i] = initial;
    return [values[i], v => { values[i] = v; }];
  }};
  const mocks = {
    react, "react/jsx-runtime": require("react/jsx-runtime"),
    "react-native": Object.fromEntries(["Modal","Text","TextInput","Pressable","View","ScrollView"].map(k => [k,k])),
    "@tanstack/react-query": {
      useQueryClient: () => ({}),
      useQuery(options) {
        return {data: options.queryKey[0] === "comments" && user ? [{comment_id:"c1",author_id:"user_writer",text:"Gute Idee"}] : []};
      },
      useMutation(options) {
        const m = { mutate: arg => { mutations.push(arg); options.mutationFn(arg); }, isPending:false };
        return m;
      },
    },
    "expo-router": {useRouter: () => ({push: p => requests.push(p)})},
    "@react-native-vector-icons/material-design-icons": "Icon",
    "@/src/lib/api": {apiPost: (path, body) => submits.push({path,body})},
    "@/src/lib/auth": {useAuth: () => ({user,loading:false})},
    "@/src/components/Toast": {useToast: () => () => {}},
    "@/src/theme": {makeStyles: () => () => ({}),useTheme: () => ({colors:{}})},
  };
  const js = ts.transpileModule(fs.readFileSync("src/components/CommentsSection.tsx","utf8"), {
    compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX},
  }).outputText;
  const exports = {};
  vm.runInNewContext(js, {exports, require: k => { if (!(k in mocks)) throw Error(k); return mocks[k]; }});
  function walk(n) {
    if (Array.isArray(n)) return n.flatMap(walk);
    if (!n?.props || (n.type === "Modal" && !n.props.visible)) return [];
    return [n,...walk(n.props.children)];
  }
  function nodes() { slot = 0; return walk(exports.CommentsSection({glitchId})); }
  return {nodes, id: k => nodes().find(n => n.props.testID === k)?.props, requests, submits};
}

test("ideas are submitted for review only after accepting the rules", () => {
  const ui = screen(undefined);
  assert.equal(ui.id("report-glitch-button"), undefined);
  ui.id("comment-input").onChangeText("Mehr Filter bitte");
  assert.equal(ui.id("comment-send-button").disabled, true);
  ui.nodes().find(n => n.props.accessibilityRole === "checkbox").props.onPress();
  assert.equal(ui.id("comment-send-button").disabled, false);
  ui.id("comment-send-button").onPress();
  assert.equal(ui.submits[0].path, "/ideas/posts");
  assert.equal(ui.submits[0].body.rules_accepted, true);
  assert.ok(!ui.nodes().some(n => n.type === "Text" && n.props.children === "Mehr Filter bitte"));
});

test("deal report, comment report, and confirmed block target the right records", () => {
  const ui = screen("deal1");
  ui.id("report-glitch-button").onPress();
  ui.id("report-reason-spam").onPress();
  assert.equal(ui.submits[0].body.target_id,"deal1");
  ui.id("report-comment-c1").onPress();
  ui.id("report-reason-illegal").onPress();
  assert.equal(ui.submits[1].body.target_id,"c1");
  ui.id("block-user-c1").onPress();
  ui.id("block-confirm-button").onPress();
  assert.equal(ui.submits[2].path,"/blocks");
  assert.equal(ui.submits[2].body.user_id,"user_writer");
});

test("guests get the login instead of a composer", () => {
  const ui = screen("deal1", null);
  assert.equal(ui.id("comment-input"), undefined);
  ui.id("comments-login-button").onPress();
  assert.deepEqual(ui.requests, ["/login"]);
});
