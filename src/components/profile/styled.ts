import styled from 'styled-components/native';

export const Wrapper = styled.View`
  margin-bottom: 18px;
`;

export const Label = styled.Text`
  margin-bottom: 5px;
  font-size: 17px;
  font-family: 'Outfit-Bold';
  color: #112d20;
`;

export const Container = styled.TouchableOpacity`
  flex-direction: row;
  background-color: #ffffff;
  border-radius: 15px;
  border: 1px solid #d6dfd0;
  overflow: hidden;
  align-items: center;
  justify-content: space-between;
  padding: 16px;
  min-height: 60px;
  margin-top: 8px;
`;

export const Column = styled.View`
  flex: 1;
  margin-left: 8px;
  margin-right: 12px;
`;

export const Key = styled.Text`
  font-size: 16px;
  font-family: 'Outfit-Medium';
  color: #112d20;
  flex-wrap: wrap;
  margin-bottom: 2px;
`;

export const Value = styled.Text`
  font-size: 14px;
  font-family: 'Outfit-Regular';
  color: #456251;
  flex-wrap: wrap;
  line-height: 18px;
`;
