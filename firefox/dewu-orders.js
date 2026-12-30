// @ts-check
'use strict';
function createDewuOrders(postSigned){
  async function fetchOrders(options, signal) {
    const input = options || {};
    const pageSize = input.pageSize === undefined ? 20 : Number(input.pageSize);
    const params = {
      type: '4',
      lastId: input.lastId == null ? '' : String(input.lastId),
      communityLastId: input.communityLastId == null ? '' : String(input.communityLastId),
      pageSize: Number.isFinite(pageSize) ? pageSize : 20,
      abTest: [],
      viewVersion: 'V2',
      extInfo: {},
    };
    if (input.filterOption !== undefined && input.filterOption !== null) {
      params.filterOption = input.filterOption;
    }
    const result = await postSigned('/api/v1/app/biz-aggregate/order/buyerOrderList/agg', params, {signal});
    return { data: result.data, response: result.response, raw: result.raw, networkMs: result.networkMs };
  }

  async function fetchDetail(subOrderNo, signal) {
    const params = {
      subOrderNo: subOrderNo == null ? '' : String(subOrderNo),
      viewVersion: 'V2',
      clientView: 'V2',
      extInfo: {
        huanjia: '1',
        '550zhedie': '1',
        '564xuyuan': '0',
        '579_canyin_coupon': '2',
        preloadScene: '',
      },
    };
    const result = await postSigned('/api/v1/app/order-biz/buyerAppOrderQuery/queryDetail', params, {signal});
    return { data: result.data, response: result.response, raw: result.raw, networkMs: result.networkMs };
  }

  async function fetchTrace(subOrderNo, signal) {
    const params = {
      subOrderNo: subOrderNo == null ? '' : String(subOrderNo),
      extInfo: { '564xuyuan': '0', zhuom593: '1' },
    };
    const result = await postSigned('/api/v1/app/order-interface/trade/order/logistic/detail', params, {signal});
    return { data: result.data, response: result.response, raw: result.raw, networkMs: result.networkMs };
  }

  return {fetchOrders,fetchDetail,fetchTrace}
}
