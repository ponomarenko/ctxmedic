import { h, nextTick, onMounted, watch } from "vue";
import { useRoute } from "vitepress";
import DefaultTheme from "vitepress/theme";
import "./style.css";

/** The markup of a Markdown code block, so VitePress's own copy button works in the hero. */
const command = () =>
  h("div", { class: "vp-doc hero-command" }, [
    h("div", { class: "language-bash" }, [
      h("button", { class: "copy", title: "Copy Code", "aria-label": "Copy the command" }),
      h("span", { class: "lang" }),
      h("pre", h("code", "npx ctxmedic checkup")),
    ]),
  ]);

/** The longest menu group does not fit on a laptop screen, so bring the current page's item into view. */
async function showCurrentItem() {
  await nextTick();
  const menu = document.querySelector(".VPSidebar");
  const item = menu?.querySelector(".VPSidebarItem.level-1.is-active");
  if (!menu || !item) return;
  const { top, bottom } = item.getBoundingClientRect();
  if (top < 0 || bottom > window.innerHeight) menu.scrollTop += top - window.innerHeight / 2;
}

export default {
  extends: DefaultTheme,
  Layout: () => h(DefaultTheme.Layout, null, { "home-hero-info-after": command }),
  setup() {
    const route = useRoute();
    onMounted(showCurrentItem);
    watch(() => route.path, showCurrentItem, { flush: "post" });
  },
};
