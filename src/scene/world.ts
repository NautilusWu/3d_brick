/**
 * 世界的大小：这些数字一起决定“能在多大的地方搭东西”。
 * 放在一个文件里，改大改小时不会漏掉某一处。
 */

/** 位置输入框每个轴的上下限（世界坐标，格） */
export const WORLD_LIMIT = 1000;

/** 相机离观察点最远多少格（滚轮拉远的极限） */
export const CAMERA_MAX_DISTANCE = 200;
/** 相机离观察点最近多少格 */
export const CAMERA_MIN_DISTANCE = 1.5;

/** 相机能画出来的最远距离：要比“最远观察距离 + 世界半径”还大，远处的东西才不会被切掉 */
export const CAMERA_FAR = 3000;

/** 有地面的背景（草地、海边……）的地面半径：比位置上限再大一点，走到边上也看不到地面的边 */
export const GROUND_RADIUS = WORLD_LIMIT + 200;

/** 自动摆放新物体时，从原点往外找空地最多找多少圈（每圈至少 1.5 格） */
export const AUTO_PLACE_RINGS = 60;

/** 阳光阴影覆盖的范围（以相机看着的点为中心，半边长，格）：随相机距离在这两个数之间变化 */
export const SHADOW_MIN_HALF = 15;
export const SHADOW_MAX_HALF = 120;
