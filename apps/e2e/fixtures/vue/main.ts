import '@surgijs/ui';
import '@surgijs/ui/themes.css';
import { createStore } from '@surgijs/store';
import { fromStore } from '@surgijs/store/vue';
import { createApp, defineComponent, h, ref } from 'vue';

const store = createStore({ clicks: 0 });

const App = defineComponent({
  setup() {
    const local = ref(0);
    const clicks = fromStore(store, (s) => s.clicks);
    const loading = ref(false);
    return () =>
      h('main', [
        h('h1', 'SurgiJS in Vue'),
        h('s-button', { id: 'add', variant: 'primary', onClick: () => (local.value++, store.set({ clicks: store.get((s) => s.clicks) + 1 })) }, 'Add'),
        h('s-button', { id: 'busy', variant: 'secondary', loading: loading.value, onClick: () => (loading.value = !loading.value) }, 'Toggle loading'),
        h('p', { id: 'local' }, `local ${local.value}`),
        h('p', { id: 'store' }, `store ${clicks.value}`),
      ]);
  },
});

createApp(App).mount('#app');
