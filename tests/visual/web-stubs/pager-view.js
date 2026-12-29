/* Web stand-in for react-native-pager-view: a paging horizontal ScrollView.
   Layout-faithful enough for visual measurement; not a feature port. */
import React from 'react'
import { ScrollView, View, useWindowDimensions } from 'react-native'

const PagerView = React.forwardRef(function PagerView({ children, style, initialPage = 0, onPageSelected }, ref) {
  const { width } = useWindowDimensions()
  const sv = React.useRef(null)
  React.useImperativeHandle(ref, () => ({
    setPage: i => sv.current?.scrollTo({ x: i * width, animated: true }),
    setPageWithoutAnimation: i => sv.current?.scrollTo({ x: i * width, animated: false }),
    setScrollEnabled: () => {},
  }))
  return (
    <ScrollView ref={sv} horizontal pagingEnabled style={style} showsHorizontalScrollIndicator={false}
      contentOffset={{ x: initialPage * width, y: 0 }}
      onMomentumScrollEnd={e => onPageSelected?.({ nativeEvent: { position: Math.round(e.nativeEvent.contentOffset.x / width) } })}>
      {React.Children.map(children, c => <View style={{ width }}>{c}</View>)}
    </ScrollView>
  )
})
export default PagerView
export { PagerView }
