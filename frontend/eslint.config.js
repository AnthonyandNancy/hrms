import js from '@eslint/js'
import pluginVue from 'eslint-plugin-vue'
import globals from 'globals'
import tseslint from 'typescript-eslint'

// Registered by app.use(ElementPlus) and app.use(router) in src/main.ts.
const globalComponents = [
  'ElAffix', 'ElAlert', 'ElAnchor', 'ElAnchorLink',
  'ElAside', 'ElAutoResizer', 'ElAutocomplete', 'ElAvatar',
  'ElAvatarGroup', 'ElBacktop', 'ElBadge', 'ElBreadcrumb',
  'ElBreadcrumbItem', 'ElButton', 'ElButtonGroup', 'ElCalendar',
  'ElCard', 'ElCarousel', 'ElCarouselItem', 'ElCascader',
  'ElCascaderPanel', 'ElCheckTag', 'ElCheckbox', 'ElCheckboxButton',
  'ElCheckboxGroup', 'ElCol', 'ElCollapse', 'ElCollapseItem',
  'ElCollapseTransition', 'ElColorPicker', 'ElColorPickerPanel', 'ElConfigProvider',
  'ElContainer', 'ElCountdown', 'ElDatePicker', 'ElDatePickerPanel',
  'ElDescriptions', 'ElDescriptionsItem', 'ElDialog', 'ElDivider',
  'ElDrawer', 'ElDropdown', 'ElDropdownItem', 'ElDropdownMenu',
  'ElEmpty', 'ElFooter', 'ElForm', 'ElFormItem',
  'ElHeader', 'ElIcon', 'ElImage', 'ElImageViewer',
  'ElInput', 'ElInputNumber', 'ElInputOtp', 'ElInputTag',
  'ElLink', 'ElMain', 'ElMention', 'ElMenu',
  'ElMenuItem', 'ElMenuItemGroup', 'ElOption', 'ElOptionGroup',
  'ElPageHeader', 'ElPagination', 'ElPopconfirm', 'ElPopover',
  'ElPopper', 'ElProgress', 'ElRadio', 'ElRadioButton',
  'ElRadioGroup', 'ElRate', 'ElResult', 'ElRow',
  'ElScrollbar', 'ElSegmented', 'ElSelect', 'ElSelectV2',
  'ElSkeleton', 'ElSkeletonItem', 'ElSlider', 'ElSpace',
  'ElSplitter', 'ElSplitterPanel', 'ElStatistic', 'ElStep',
  'ElSteps', 'ElSubMenu', 'ElSwitch', 'ElTabPane',
  'ElTable', 'ElTableColumn', 'ElTableV2', 'ElTabs',
  'ElTag', 'ElText', 'ElTimePicker', 'ElTimeSelect',
  'ElTimeline', 'ElTimelineItem', 'ElTooltip', 'ElTour',
  'ElTourStep', 'ElTransfer', 'ElTree', 'ElTreeSelect',
  'ElTreeV2', 'ElUpload', 'ElWatermark',
  'RouterLink', 'RouterView',
]

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'coverage/**',
      'node_modules/**',
      'playwright-report/**',
      'playwright-report-real/**',
      'test-results/**',
      'src/generated/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...pluginVue.configs['flat/recommended'],
  {
    files: ['**/*.vue'],
    languageOptions: {
      parserOptions: {
        parser: tseslint.parser,
        extraFileExtensions: ['.vue'],
        sourceType: 'module',
      },
    },
  },
  {
    files: ['**/*.{ts,vue}'],
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
    rules: {
      'vue/no-undef-components': ['error', { ignorePatterns: globalComponents.map((name) => `^${name}$`) }],
      'vue/multi-word-component-names': 'off',
      'vue/require-default-prop': 'off',
      'vue/no-v-html': 'off',
      'vue/max-attributes-per-line': 'off',
      'vue/html-self-closing': 'off',
      'vue/singleline-html-element-content-newline': 'off',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
      'no-console': ['warn', { allow: ['warn', 'error'] }],
    },
  },
  {
    files: ['src/modules/**/*.{ts,vue}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/views', '@/views/*'],
              message: '模块页面不得依赖旧 views 壳；请迁入 modules。',
            },
            {
              group: ['@/modules/*/pages', '@/modules/*/pages/*'],
              message: '页面之间不得互相 import；共享逻辑放 components/ 或 shared/。',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['scripts/**/*.mjs'],
    languageOptions: {
      globals: { ...globals.node },
    },
  },
  {
    files: ['**/*.spec.ts', 'tests/**/*.ts', 'playwright.config.ts'],
    rules: {
      'no-console': 'off',
    },
  },
)
